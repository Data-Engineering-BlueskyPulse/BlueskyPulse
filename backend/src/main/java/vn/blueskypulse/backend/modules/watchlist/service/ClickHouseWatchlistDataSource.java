package vn.blueskypulse.backend.modules.watchlist.service;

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
import vn.blueskypulse.backend.modules.analytics.dto.SourceDescriptor;
import vn.blueskypulse.backend.modules.watchlist.dto.WatchlistAnalyticsDtos.*;

/** New mentions per watchlist from the watchlist rollups; mentions are counted, never retracted. */
public class ClickHouseWatchlistDataSource implements WatchlistDataSource {
  private final LiveAnalytics live;
  private final SourceBounds bounds;

  public ClickHouseWatchlistDataSource(LiveAnalytics live) {
    this.live = live;
    this.bounds =
        new SourceBounds(
            live.clickHouse(), live.clock(), "bucket_time", List.of("watchlist_minute"));
  }

  @Override
  public SourceDescriptor describe() {
    return bounds.describe();
  }

  @Override
  public List<Watchlist> catalogue() {
    return names().entrySet().stream()
        .map(entry -> new Watchlist(entry.getKey(), entry.getValue()))
        .toList();
  }

  @Override
  public Series series(WatchlistQuery query) {
    Watchlist watchlist = require(query.watchlistId());
    var window = query.window();
    boolean isHourly = window.bucket().equals("hour");
    boolean readsHourTable = isHourly && TimeBucket.isWholeHours(window.from(), window.to());
    String sql =
        """
        SELECT %s AS bucket, sumMerge(mention_count_state) AS mentions
        FROM %s
        WHERE watchlist_id = {watchlist_id:String}
          AND bucket_time >= {date_from:DateTime('UTC')}
          AND bucket_time < {date_to:DateTime('UTC')}
        GROUP BY bucket
        """
            .formatted(
                isHourly ? "toStartOfHour(bucket_time)" : "bucket_time",
                readsHourTable ? "watchlist_hour" : "watchlist_minute");
    var counts = new HashMap<Instant, Long>();
    for (JsonNode row : live.clickHouse().query(sql, parameters(query)))
      counts.put(instant(row, "bucket"), number(row, "mentions"));
    var slots =
        TimeBucket.between(window.from(), window.to(), window.bucket(), live.clock().instant());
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
        watchlist,
        buckets.stream().mapToLong(Bucket::count).sum(),
        TimeBucket.overallStatus(slots),
        buckets);
  }

  @Override
  public Evidence evidence(WatchlistQuery query) {
    require(query.watchlistId());
    var parameters = parameters(query);
    // The total is the number the chart shows, so it comes from the rollup, not a scan of checks.
    String totalSql =
        """
        SELECT sumMerge(mention_count_state) AS mentions
        FROM watchlist_minute
        WHERE watchlist_id = {watchlist_id:String}
          AND bucket_time >= {date_from:DateTime('UTC')}
          AND bucket_time < {date_to:DateTime('UTC')}
        """;
    long total = number(live.clickHouse().query(totalSql, parameters).get(0), "mentions");
    // One row more than the page tells whether another page exists, whatever the rollup total says.
    parameters.put("offset", String.valueOf(query.offset()));
    parameters.put("limit", String.valueOf(query.limit() + 1));
    String pageSql =
        """
        SELECT record_uri, event_time, matched.matched_keywords AS keywords
        FROM post_watchlist_checks ARRAY JOIN matches AS matched
        WHERE operation = 'create'
          AND matched.watchlist_id = {watchlist_id:String}
          AND event_time >= {date_from:DateTime('UTC')}
          AND event_time < {date_to:DateTime('UTC')}
        ORDER BY event_time DESC, record_uri ASC
        LIMIT {limit:UInt32} OFFSET {offset:UInt32}
        """;
    var rows = live.clickHouse().query(pageSql, parameters);
    var mentions = rows.stream().limit(query.limit()).toList();
    var posts = posts(mentions.stream().map(row -> text(row, "record_uri")).toList());
    var items =
        mentions.stream()
            .map(
                row -> {
                  JsonNode post = posts.get(text(row, "record_uri"));
                  return new EvidencePost(
                      text(row, "record_uri"),
                      post == null ? null : text(post, "author_did"),
                      instant(row, "event_time"),
                      post == null ? null : text(post, "text_raw"),
                      post == null ? null : text(post, "lang"),
                      texts(row, "keywords"));
                })
            .toList();
    return new Evidence(items, total, query.offset(), query.limit(), rows.size() > query.limit());
  }

  /** Author, text and language of the listed posts, found by their primary key. */
  private Map<String, JsonNode> posts(List<String> recordUris) {
    var posts = new HashMap<String, JsonNode>();
    if (recordUris.isEmpty()) return posts;
    String sql =
        """
        SELECT record_uri, author_did, text_raw, lang
        FROM post_changes
        WHERE record_uri IN {record_uris:Array(String)}
          AND operation = 'create'
        """;
    for (JsonNode row : live.clickHouse().query(sql, Map.of("record_uris", array(recordUris))))
      posts.putIfAbsent(text(row, "record_uri"), row);
    return posts;
  }

  private Map<String, String> names() {
    return LiveLabels.watchlists(live, "watchlist_hour", "watchlist_id");
  }

  private Watchlist require(String id) {
    String name = names().get(id);
    if (name == null) throw new ApiException(404, "WATCHLIST_NOT_FOUND", "Watchlist not found.");
    return new Watchlist(id, name);
  }

  private static Map<String, String> parameters(WatchlistQuery query) {
    var parameters = new HashMap<String, String>();
    parameters.put("watchlist_id", query.watchlistId());
    parameters.put("date_from", dateTime(query.window().from()));
    parameters.put("date_to", dateTime(query.window().to()));
    return parameters;
  }
}
