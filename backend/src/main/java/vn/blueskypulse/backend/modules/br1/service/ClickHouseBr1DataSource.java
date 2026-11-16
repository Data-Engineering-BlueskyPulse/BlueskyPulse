package vn.blueskypulse.backend.modules.br1.service;

import static vn.blueskypulse.backend.modules.analytics.clickhouse.ClickHouseValues.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;
import java.util.*;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.analytics.clickhouse.LiveAnalytics;
import vn.blueskypulse.backend.modules.analytics.clickhouse.LiveLabels;
import vn.blueskypulse.backend.modules.analytics.clickhouse.SourceBounds;
import vn.blueskypulse.backend.modules.analytics.clickhouse.TimeBucket;
import vn.blueskypulse.backend.modules.analytics.dto.SourceDescriptor;
import vn.blueskypulse.backend.modules.br1.dto.Br1Dtos.*;

/**
 * New-post counts from the topic and hashtag rollups. A bucket without a row is an observed zero;
 * buckets cut by the window or still open are partial.
 */
public class ClickHouseBr1DataSource implements Br1DataSource {
  /** Rollup tables and label column of one label kind; constants, never request input. */
  private record Rollup(
      String minuteTable, String hourTable, String labelColumn, String postsColumn) {
    static Rollup of(String kind) {
      return kind.equals("topic")
          ? new Rollup("topic_minute", "topic_hour", "topic_id", "topic_ids")
          : new Rollup("tag_minute", "tag_hour", "tag", "hashtags");
    }
  }

  private final LiveAnalytics live;
  private final SourceBounds bounds;

  public ClickHouseBr1DataSource(LiveAnalytics live) {
    this.live = live;
    this.bounds =
        new SourceBounds(
            live.clickHouse(), live.clock(), "bucket_time", List.of("topic_minute", "tag_minute"));
  }

  @Override
  public SourceDescriptor describe() {
    return bounds.describe();
  }

  @Override
  public List<Label> labels(String kind) {
    return LiveLabels.asLabels(names(kind), Label::new);
  }

  private Map<String, String> names(String kind) {
    Rollup rollup = Rollup.of(kind);
    return kind.equals("topic")
        ? LiveLabels.topics(live, rollup.hourTable(), rollup.labelColumn())
        : LiveLabels.hashtags(live, rollup.hourTable(), rollup.labelColumn());
  }

  @Override
  public List<Series> series(Br1Query query, List<String> labelIds) {
    Map<String, String> names = namesOf(query.kind(), labelIds);
    Rollup rollup = Rollup.of(query.kind());
    boolean isHourly = query.bucket().equals("hour");
    boolean readsHourTable = isHourly && TimeBucket.isWholeHours(query.from(), query.to());
    String sql =
        """
        SELECT %s AS label, %s AS bucket, sumMerge(post_count_state) AS posts
        FROM %s
        WHERE %s IN {labels:Array(String)}
          AND bucket_time >= {date_from:DateTime('UTC')}
          AND bucket_time < {date_to:DateTime('UTC')}
        GROUP BY label, bucket
        """
            .formatted(
                rollup.labelColumn(),
                isHourly ? "toStartOfHour(bucket_time)" : "bucket_time",
                readsHourTable ? rollup.hourTable() : rollup.minuteTable(),
                rollup.labelColumn());
    var counts = new HashMap<String, Map<Instant, Long>>();
    for (JsonNode row :
        live.clickHouse().query(sql, window(query, Map.of("labels", array(labelIds)))))
      counts
          .computeIfAbsent(text(row, "label"), label -> new HashMap<>())
          .put(instant(row, "bucket"), number(row, "posts"));
    Instant now = live.clock().instant();
    return labelIds.stream()
        .map(id -> series(query, id, names.get(id), counts.getOrDefault(id, Map.of()), now))
        .toList();
  }

  private Series series(
      Br1Query query, String labelId, String name, Map<Instant, Long> counts, Instant now) {
    var slots = TimeBucket.between(query.from(), query.to(), query.bucket(), now);
    var buckets =
        slots.stream()
            .map(
                slot ->
                    new Bucket(
                        slot.from(),
                        slot.to(),
                        counts.getOrDefault(slot.start(), 0L),
                        slot.status(),
                        slot.clipped()))
            .toList();
    return new Series(
        labelId,
        name,
        buckets.stream().mapToLong(Bucket::count).sum(),
        TimeBucket.overallStatus(slots),
        buckets);
  }

  @Override
  public List<Rank> top(Br1Query query, int topN) {
    Rollup rollup = Rollup.of(query.kind());
    String sql =
        """
        SELECT %s AS label, sumMerge(post_count_state) AS posts
        FROM %s
        WHERE bucket_time >= {date_from:DateTime('UTC')}
          AND bucket_time < {date_to:DateTime('UTC')}
        GROUP BY label
        ORDER BY posts DESC, label ASC
        LIMIT {top_n:UInt32}
        """
            .formatted(rollup.labelColumn(), rollup.minuteTable());
    var rows = live.clickHouse().query(sql, window(query, Map.of("top_n", String.valueOf(topN))));
    Map<String, String> names = names(query.kind());
    String status = query.to().isAfter(live.clock().instant()) ? "partial" : "complete";
    return rows.stream()
        .map(
            row -> {
              String id = text(row, "label");
              return new Rank(id, names.getOrDefault(id, id), number(row, "posts"), status);
            })
        .toList();
  }

  @Override
  public Evidence evidence(Br1Query query, String label, int offset, int limit) {
    namesOf(query.kind(), List.of(label));
    Rollup rollup = Rollup.of(query.kind());
    var parameters = window(query, Map.of("label", label));
    // The total is the number the chart shows, so it comes from the rollup, not a scan of posts.
    String totalSql =
        """
        SELECT sumMerge(post_count_state) AS posts
        FROM %s
        WHERE %s = {label:String}
          AND bucket_time >= {date_from:DateTime('UTC')}
          AND bucket_time < {date_to:DateTime('UTC')}
        """
            .formatted(rollup.minuteTable(), rollup.labelColumn());
    long total = number(live.clickHouse().query(totalSql, parameters).get(0), "posts");
    // One row more than the page tells whether another page exists, whatever the rollup total says.
    parameters.put("offset", String.valueOf(offset));
    parameters.put("limit", String.valueOf(limit + 1));
    String pageSql =
        """
        SELECT record_uri, author_did, event_time, text_raw, lang, %s AS labels
        FROM post_changes
        WHERE operation = 'create'
          AND event_time >= {date_from:DateTime('UTC')}
          AND event_time < {date_to:DateTime('UTC')}
          AND has(%s, {label:String})
        ORDER BY event_time DESC, record_uri ASC
        LIMIT {limit:UInt32} OFFSET {offset:UInt32}
        """
            .formatted(rollup.postsColumn(), rollup.postsColumn());
    var rows = live.clickHouse().query(pageSql, parameters);
    var items =
        rows.stream()
            .limit(limit)
            .map(
                row ->
                    new EvidencePost(
                        text(row, "record_uri"),
                        text(row, "author_did"),
                        instant(row, "event_time"),
                        text(row, "text_raw"),
                        text(row, "lang"),
                        texts(row, "labels")))
            .toList();
    return new Evidence(items, offset, limit, (int) total, rows.size() > limit);
  }

  /** Names of the requested labels; an id that is neither in the catalogue nor in data is 404. */
  private Map<String, String> namesOf(String kind, List<String> labelIds) {
    Map<String, String> names = names(kind);
    if (!names.keySet().containsAll(labelIds))
      throw new ApiException(404, "LABEL_NOT_FOUND", "Label not found.");
    return names;
  }

  private static Map<String, String> window(Br1Query query, Map<String, String> others) {
    var parameters = new HashMap<>(others);
    parameters.put("date_from", dateTime(query.from()));
    parameters.put("date_to", dateTime(query.to()));
    return parameters;
  }
}
