package vn.blueskypulse.backend.modules.activityhours.service;

import static vn.blueskypulse.backend.modules.analytics.clickhouse.ClickHouseValues.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.activityhours.domain.ActivityHourSnapshot;
import vn.blueskypulse.backend.modules.activityhours.domain.ActivityHourSnapshot.Hour;
import vn.blueskypulse.backend.modules.activityhours.dto.ActivityHourDtos.*;
import vn.blueskypulse.backend.modules.analytics.clickhouse.LiveAnalytics;
import vn.blueskypulse.backend.modules.analytics.clickhouse.LiveLabels;
import vn.blueskypulse.backend.modules.analytics.clickhouse.SourceBounds;

/**
 * Hourly posts and interactions from the hour rollups. The pipeline publishes no coverage record,
 * and a missing row cannot tell a quiet hour from an ingestion gap, so every hour is reported with
 * unknown coverage. Averages stay unavailable until a coverage source exists.
 */
public class ClickHouseActivityHourDataSource implements ActivityHourDataSource {
  private static final String UNKNOWN = "unknown";
  private static final String COVERAGE_UNKNOWN = "COVERAGE_UNKNOWN";

  /** Posts and interactions of a label come from two rollups; names are constants. */
  private static final String POSTS_AND_INTERACTIONS =
      """
      SELECT bucket_time, sum(posts) AS new_post_count, sum(interactions) AS interaction_count
      FROM (
        SELECT bucket_time, sumMerge(post_count_state) AS posts, toUInt64(0) AS interactions
        FROM %1$s
        WHERE %2$s = {value:String}
          AND bucket_time >= {date_from:DateTime('UTC')}
          AND bucket_time < {date_to:DateTime('UTC')}
        GROUP BY bucket_time
        UNION ALL
        SELECT bucket_time, toUInt64(0) AS posts,
               sumMerge(interaction_count_state) AS interactions
        FROM %3$s
        WHERE %4$s = {value:String}
          AND bucket_time >= {date_from:DateTime('UTC')}
          AND bucket_time < {date_to:DateTime('UTC')}
        GROUP BY bucket_time
      )
      GROUP BY bucket_time
      """;

  private static final String LANGUAGE_HOURS =
      """
      SELECT bucket_time,
             sumMerge(new_post_count_state) AS new_post_count,
             sumMerge(interaction_count_state) AS interaction_count
      FROM language_hour
      WHERE bucket_time >= {date_from:DateTime('UTC')}
        AND bucket_time < {date_to:DateTime('UTC')}
        %s
      GROUP BY bucket_time
      """;

  private final LiveAnalytics live;
  private final SourceBounds bounds;

  public ClickHouseActivityHourDataSource(LiveAnalytics live) {
    this.live = live;
    this.bounds =
        new SourceBounds(live.clickHouse(), live.clock(), "bucket_time", List.of("language_hour"));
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
        labels(LiveLabels.languages(live)), labels(hashtagNames()), labels(topicNames()));
  }

  @Override
  public ActivityHourSnapshot load(ActivityHourQuery query) {
    Scope scope = query.scope();
    requireLabel(scope);
    var parameters = new HashMap<String, String>();
    parameters.put("date_from", dateTime(query.window().from()));
    parameters.put("date_to", dateTime(query.window().to()));
    if (!scope.kind().equals("all")) parameters.put("value", scope.value());
    var counts = new HashMap<Instant, long[]>();
    for (JsonNode row : live.clickHouse().query(sql(scope.kind()), parameters))
      counts.put(
          instant(row, "bucket_time"),
          new long[] {number(row, "new_post_count"), number(row, "interaction_count")});
    long[] none = {0, 0};
    var hours = new ArrayList<Hour>();
    for (Instant hour = query.window().from();
        hour.isBefore(query.window().to());
        hour = hour.plusSeconds(3600)) {
      long[] count = counts.getOrDefault(hour, none);
      hours.add(new Hour(hour, count[0], count[1], UNKNOWN, COVERAGE_UNKNOWN));
    }
    return new ActivityHourSnapshot(scope, hours);
  }

  private static String sql(String kind) {
    return switch (kind) {
      case "language" -> LANGUAGE_HOURS.formatted("AND lang = {value:String}");
      case "topic" ->
          POSTS_AND_INTERACTIONS.formatted(
              "topic_hour", "topic_id", "post_interaction_by_topic_hour", "topic_id");
      case "hashtag" ->
          POSTS_AND_INTERACTIONS.formatted(
              "tag_hour", "tag", "post_interaction_by_hashtag_hour", "hashtag");
      default -> LANGUAGE_HOURS.formatted("");
    };
  }

  private void requireLabel(Scope scope) {
    Map<String, String> names =
        switch (scope.kind()) {
          case "language" -> LiveLabels.languages(live);
          case "topic" -> topicNames();
          case "hashtag" -> hashtagNames();
          default -> null;
        };
    if (names != null && !names.containsKey(scope.value()))
      throw new ApiException(404, "LABEL_NOT_FOUND", "Choose a value from the activity catalogue.");
  }

  private Map<String, String> topicNames() {
    return LiveLabels.topics(live, "topic_hour", "topic_id");
  }

  private Map<String, String> hashtagNames() {
    return LiveLabels.hashtags(live, "tag_hour", "tag");
  }

  private static List<Label> labels(Map<String, String> names) {
    return names.entrySet().stream()
        .map(entry -> new Label(entry.getKey(), entry.getValue()))
        .toList();
  }
}
