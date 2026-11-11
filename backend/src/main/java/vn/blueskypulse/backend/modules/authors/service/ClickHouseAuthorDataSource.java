package vn.blueskypulse.backend.modules.authors.service;

import static vn.blueskypulse.backend.modules.analytics.clickhouse.ClickHouseValues.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.analytics.clickhouse.LiveAnalytics;
import vn.blueskypulse.backend.modules.analytics.clickhouse.LiveLabels;
import vn.blueskypulse.backend.modules.analytics.clickhouse.SourceBounds;
import vn.blueskypulse.backend.modules.analytics.clickhouse.TimeBucket;
import vn.blueskypulse.backend.modules.authors.dto.AuthorAnalyticsDtos.*;

/**
 * Authors of one topic from the author rollups. The rollups already leave out self-engagement, and
 * authors are identified by DID because the pipeline stores no profile.
 */
public class ClickHouseAuthorDataSource implements AuthorDataSource {
  private static final String AUTHOR_TOTALS =
      """
      SELECT author_did,
             sumMerge(new_post_count_state) AS new_post_count,
             sumMerge(interaction_count_state) AS interaction_count,
             uniqExactMerge(engager_count_state) AS distinct_engagers
      FROM %s
      WHERE topic_id = {topic_id:String}
        AND bucket_time >= {date_from:DateTime('UTC')}
        AND bucket_time < {date_to:DateTime('UTC')}
      """;

  private final LiveAnalytics live;
  private final SourceBounds bounds;

  public ClickHouseAuthorDataSource(LiveAnalytics live) {
    this.live = live;
    this.bounds =
        new SourceBounds(
            live.clickHouse(), live.clock(), "bucket_time", List.of("author_topic_minute"));
  }

  @Override
  public Descriptor describe() {
    return bounds
        .current()
        .map(range -> new Descriptor(true, null, range.from(), range.to()))
        .orElseGet(() -> new Descriptor(false, null, null, null));
  }

  @Override
  public Catalogue catalogue() {
    return new Catalogue(
        topicNames().entrySet().stream()
            .map(entry -> new Topic(entry.getKey(), entry.getValue()))
            .toList());
  }

  @Override
  public Ranking ranking(AuthorQuery query) {
    requireTopic(query);
    // The metric is one of three values checked by AuthorQuery, so it is safe as a column name.
    String sql =
        AUTHOR_TOTALS.formatted(table(query))
            + "GROUP BY author_did ORDER BY %s DESC, author_did ASC LIMIT {top_n:UInt32}"
                .formatted(metricColumn(query.metric()));
    var parameters = parameters(query);
    parameters.put("top_n", String.valueOf(query.topN()));
    return new Ranking(
        query.topicId(),
        query.metric(),
        query.topN(),
        live.clickHouse().query(sql, parameters).stream()
            .map(
                row ->
                    new Row(
                        text(row, "author_did"),
                        number(row, "new_post_count"),
                        number(row, "interaction_count"),
                        number(row, "distinct_engagers")))
            .toList());
  }

  @Override
  public Series series(AuthorQuery query) {
    requireTopic(query);
    var parameters = parameters(query);
    parameters.put("author_did", query.authorDid());
    var totals =
        live.clickHouse()
            .query(
                AUTHOR_TOTALS.formatted(table(query))
                    + "AND author_did = {author_did:String} GROUP BY author_did",
                parameters);
    if (totals.isEmpty())
      throw new ApiException(
          404,
          "AUTHOR_NOT_FOUND",
          "Author has no eligible activity in the selected topic and window.");
    String hourly =
        """
        SELECT toStartOfHour(bucket_time) AS bucket,
               sumMerge(new_post_count_state) AS new_post_count,
               sumMerge(interaction_count_state) AS interaction_count
        FROM %s
        WHERE topic_id = {topic_id:String}
          AND author_did = {author_did:String}
          AND bucket_time >= {date_from:DateTime('UTC')}
          AND bucket_time < {date_to:DateTime('UTC')}
        GROUP BY bucket
        """
            .formatted(table(query));
    var counts = new HashMap<Instant, long[]>();
    for (JsonNode row : live.clickHouse().query(hourly, parameters))
      counts.put(
          instant(row, "bucket"),
          new long[] {number(row, "new_post_count"), number(row, "interaction_count")});
    long[] none = {0, 0};
    var buckets =
        TimeBucket.between(
                query.window().from(), query.window().to(), "hour", live.clock().instant())
            .stream()
            .map(
                slot -> {
                  long[] count = counts.getOrDefault(slot.start(), none);
                  return new Bucket(
                      slot.from(), slot.to(), count[0], count[1], slot.clipped(), slot.status());
                })
            .toList();
    JsonNode total = totals.get(0);
    return new Series(
        query.topicId(),
        query.authorDid(),
        new Totals(
            number(total, "new_post_count"),
            number(total, "interaction_count"),
            number(total, "distinct_engagers")),
        buckets);
  }

  private static String metricColumn(String metric) {
    return switch (metric) {
      case "new_post_count" -> "new_post_count";
      case "distinct_engagers" -> "distinct_engagers";
      case "interaction_count" -> "interaction_count";
      default -> throw new IllegalArgumentException("Unsupported author metric");
    };
  }

  private static String table(AuthorQuery query) {
    return TimeBucket.isWholeHours(query.window().from(), query.window().to())
        ? "author_topic_hour"
        : "author_topic_minute";
  }

  private static Map<String, String> parameters(AuthorQuery query) {
    var parameters = new HashMap<String, String>();
    parameters.put("topic_id", query.topicId());
    parameters.put("date_from", dateTime(query.window().from()));
    parameters.put("date_to", dateTime(query.window().to()));
    return parameters;
  }

  private void requireTopic(AuthorQuery query) {
    if (!topicNames().containsKey(query.topicId()))
      throw new ApiException(404, "TOPIC_NOT_FOUND", "Topic not found.");
  }

  private Map<String, String> topicNames() {
    return LiveLabels.topics(live, "author_topic_hour", "topic_id");
  }
}
