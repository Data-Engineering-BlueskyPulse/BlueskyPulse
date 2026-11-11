package vn.blueskypulse.backend.modules.languages.service;

import static vn.blueskypulse.backend.modules.analytics.clickhouse.ClickHouseValues.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.analytics.clickhouse.LiveAnalytics;
import vn.blueskypulse.backend.modules.analytics.clickhouse.LiveLabels;
import vn.blueskypulse.backend.modules.analytics.clickhouse.SourceBounds;
import vn.blueskypulse.backend.modules.analytics.clickhouse.TimeBucket;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsWindow;
import vn.blueskypulse.backend.modules.languages.domain.LanguageMetrics;
import vn.blueskypulse.backend.modules.languages.dto.LanguageAnalyticsDtos.*;

/**
 * Activity per language from the language rollups, self-engagement included. Top hashtags exist for
 * the all-posts scope only; a topic scope reports them as unsupported instead of unfiltered.
 */
public class ClickHouseLanguageDataSource implements LanguageDataSource {
  private record Counts(long newPosts, long interactions) {}

  private final LiveAnalytics live;
  private final SourceBounds bounds;

  public ClickHouseLanguageDataSource(LiveAnalytics live) {
    this.live = live;
    this.bounds =
        new SourceBounds(
            live.clickHouse(), live.clock(), "bucket_time", List.of("language_minute"));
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
        LiveLabels.languages(live).entrySet().stream()
            .map(entry -> new Language(entry.getKey(), entry.getValue()))
            .toList(),
        topicNames().entrySet().stream()
            .map(entry -> new Topic(entry.getKey(), entry.getValue()))
            .toList());
  }

  @Override
  public Comparison compare(LanguageQuery query) {
    requireTopic(query);
    String sql =
        """
        SELECT lang,
               sumMerge(new_post_count_state) AS new_post_count,
               uniqExactMerge(active_post_count_state) AS active_post_count,
               uniqExactMerge(author_count_state) AS active_authors,
               sumMerge(interaction_count_state) AS interaction_count,
               uniqExactMerge(responded_post_count_state) AS posts_with_response
        FROM %s
        WHERE bucket_time >= {date_from:DateTime('UTC')}
          AND bucket_time < {date_to:DateTime('UTC')}
          %s
        GROUP BY lang
        """
            .formatted(table(query, wholeHours(query)), topicCondition(query));
    var rowsByLanguage = new HashMap<String, Row>();
    long allLanguagePosts = 0;
    for (JsonNode stored : live.clickHouse().query(sql, parameters(query))) {
      Row row = row(stored);
      rowsByLanguage.put(row.lang(), row);
      // The share's denominator covers every stored language, not only the selected ones.
      allLanguagePosts = LanguageMetrics.safeSum(allLanguagePosts, row.active_post_count());
    }
    var selected =
        query.langs().stream()
            .map(lang -> rowsByLanguage.getOrDefault(lang, noActivity(lang)))
            .sorted(
                Comparator.comparingLong(Row::interaction_count)
                    .reversed()
                    .thenComparing(Row::lang))
            .toList();
    long unknownPosts =
        rowsByLanguage.containsKey("unknown")
            ? rowsByLanguage.get("unknown").active_post_count()
            : 0;
    return new Comparison(
        scope(query),
        selected,
        new UnknownShare(
            unknownPosts,
            allLanguagePosts,
            allLanguagePosts == 0 ? null : (double) unknownPosts / allLanguagePosts),
        null,
        query.scope().equals("topic") ? "unsupported_for_topic" : "select_language");
  }

  private static Row row(JsonNode stored) {
    long activePosts = number(stored, "active_post_count");
    long interactions = number(stored, "interaction_count");
    long responded = number(stored, "posts_with_response");
    return new Row(
        text(stored, "lang"),
        number(stored, "new_post_count"),
        activePosts,
        number(stored, "active_authors"),
        interactions,
        responded,
        activePosts == 0 ? null : (double) interactions / activePosts,
        activePosts == 0 ? null : (double) responded / activePosts,
        activePosts == 0 ? "no_activity" : "observed");
  }

  private static Row noActivity(String lang) {
    return new Row(lang, 0, 0, 0, 0, 0, null, null, "no_activity");
  }

  @Override
  public Series series(LanguageQuery query) {
    requireTopic(query);
    String sql =
        """
        SELECT lang, toStartOfHour(bucket_time) AS bucket,
               sumMerge(new_post_count_state) AS new_post_count,
               sumMerge(interaction_count_state) AS interaction_count
        FROM %s
        WHERE lang IN {langs:Array(String)}
          AND bucket_time >= {date_from:DateTime('UTC')}
          AND bucket_time < {date_to:DateTime('UTC')}
          %s
        GROUP BY lang, bucket
        """
            .formatted(table(query, wholeHours(query)), topicCondition(query));
    var parameters = parameters(query);
    parameters.put("langs", array(query.langs()));
    var counts = new HashMap<String, Map<Instant, Counts>>();
    for (JsonNode row : live.clickHouse().query(sql, parameters))
      counts
          .computeIfAbsent(text(row, "lang"), lang -> new HashMap<>())
          .put(
              instant(row, "bucket"),
              new Counts(number(row, "new_post_count"), number(row, "interaction_count")));
    var slots =
        TimeBucket.between(
            query.window().from(), query.window().to(), "hour", live.clock().instant());
    var none = new Counts(0, 0);
    return new Series(
        scope(query),
        query.langs().stream()
            .map(
                lang ->
                    new LanguageSeries(
                        lang,
                        slots.stream()
                            .map(
                                slot -> {
                                  var count =
                                      counts
                                          .getOrDefault(lang, Map.of())
                                          .getOrDefault(slot.start(), none);
                                  return new Bucket(
                                      slot.from(),
                                      slot.to(),
                                      count.newPosts(),
                                      count.interactions(),
                                      slot.clipped(),
                                      slot.status());
                                })
                            .toList()))
            .toList());
  }

  @Override
  public TopHashtags topHashtags(LanguageQuery query) {
    requireTopic(query);
    String lang = query.langs().getFirst();
    if (query.scope().equals("topic"))
      return new TopHashtags(scope(query), lang, null, "unsupported_for_topic");
    String sql =
        """
        SELECT hashtag, uniqExactMerge(active_post_count_state) AS active_post_count
        FROM %s
        WHERE lang = {lang:String}
          AND bucket_time >= {date_from:DateTime('UTC')}
          AND bucket_time < {date_to:DateTime('UTC')}
        GROUP BY hashtag
        ORDER BY active_post_count DESC, hashtag ASC
        LIMIT {top_n:UInt32}
        """
            .formatted(wholeHours(query) ? "language_hashtag_hour" : "language_hashtag_minute");
    var parameters = parameters(query);
    parameters.put("lang", lang);
    parameters.put("top_n", String.valueOf(query.topN()));
    return new TopHashtags(
        scope(query),
        lang,
        live.clickHouse().query(sql, parameters).stream()
            .map(row -> new Hashtag(text(row, "hashtag"), number(row, "active_post_count")))
            .toList(),
        "ready");
  }

  private static String table(LanguageQuery query, boolean wholeHours) {
    return (query.scope().equals("topic") ? "language_topic" : "language")
        + (wholeHours ? "_hour" : "_minute");
  }

  private static String topicCondition(LanguageQuery query) {
    return query.scope().equals("topic") ? "AND topic_id = {topic_id:String}" : "";
  }

  private static boolean wholeHours(LanguageQuery query) {
    AnalyticsWindow window = query.window();
    return TimeBucket.isWholeHours(window.from(), window.to());
  }

  private static Map<String, String> parameters(LanguageQuery query) {
    var parameters = new HashMap<String, String>();
    parameters.put("date_from", dateTime(query.window().from()));
    parameters.put("date_to", dateTime(query.window().to()));
    if (query.scope().equals("topic")) parameters.put("topic_id", query.label());
    return parameters;
  }

  private void requireTopic(LanguageQuery query) {
    if (query.scope().equals("topic") && !topicNames().containsKey(query.label()))
      throw new ApiException(404, "TOPIC_NOT_FOUND", "Topic not found.");
  }

  private Map<String, String> topicNames() {
    return LiveLabels.topics(live, "language_topic_hour", "topic_id");
  }

  private static Scope scope(LanguageQuery query) {
    return new Scope(query.scope(), query.label());
  }
}
