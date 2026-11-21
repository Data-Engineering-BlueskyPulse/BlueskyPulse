package vn.blueskypulse.backend.modules.analytics.clickhouse;

import static org.assertj.core.api.Assertions.*;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.activityhours.service.ActivityHourQuery;
import vn.blueskypulse.backend.modules.activityhours.service.ClickHouseActivityHourDataSource;
import vn.blueskypulse.backend.modules.authors.service.AuthorQuery;
import vn.blueskypulse.backend.modules.authors.service.ClickHouseAuthorDataSource;
import vn.blueskypulse.backend.modules.br1.service.Br1Query;
import vn.blueskypulse.backend.modules.br1.service.ClickHouseBr1DataSource;
import vn.blueskypulse.backend.modules.languages.service.ClickHouseLanguageDataSource;
import vn.blueskypulse.backend.modules.languages.service.LanguageQuery;
import vn.blueskypulse.backend.modules.posts.dto.TopPostsDtos.Preview;
import vn.blueskypulse.backend.modules.posts.service.ClickHouseTopPostsDataSource;
import vn.blueskypulse.backend.modules.posts.service.TopPostsQuery;
import vn.blueskypulse.backend.modules.watchlist.service.ClickHouseWatchlistDataSource;
import vn.blueskypulse.backend.modules.watchlist.service.WatchlistQuery;

/** How each live source asks ClickHouse and turns rows into the API shape. */
class LiveSourcesTest {
  private static final Instant NOW = Instant.parse("2026-11-10T12:30:00Z");
  private final ScriptedClickHouse clickHouse = new ScriptedClickHouse();

  private static MultiValueMap<String, String> parameters(String... pairs) {
    var parameters = new LinkedMultiValueMap<String, String>();
    for (int index = 0; index < pairs.length; index += 2)
      parameters.add(pairs[index], pairs[index + 1]);
    return parameters;
  }

  private static void assertNotFound(
      org.assertj.core.api.ThrowableAssert.ThrowingCallable call, String code) {
    assertThatThrownBy(call)
        .isInstanceOfSatisfying(
            ApiException.class,
            failure -> {
              assertThat(failure.status()).isEqualTo(404);
              assertThat(failure.code()).isEqualTo(code);
            });
  }

  @Test
  void sourceBoundsCoverStoredMinutesAndAreReadOncePerHalfMinute() {
    clickHouse.answer(
        "stored_time",
        "{'first':'2026-11-09 08:15:00','last':'2026-11-10 12:29:00','stored':'40'}");
    var source = new ClickHouseBr1DataSource(clickHouse.live(NOW));

    var described = source.describe();
    source.describe();

    assertThat(described.available()).isTrue();
    assertThat(described.fixture_id()).isNull();
    assertThat(described.from()).isEqualTo("2026-11-09T08:15:00Z");
    assertThat(described.to()).isEqualTo("2026-11-10T12:30:00Z");
    assertThat(clickHouse.asked).hasSize(1);
  }

  @Test
  void anUnreachableSourceIsDescribedAsUnavailable() {
    ClickHouseClient down =
        (sql, parameters) -> {
          throw new ApiException(503, "SOURCE_UNAVAILABLE", "down");
        };
    var live =
        new LiveAnalytics(down, clickHouse.live(NOW).catalogue(), clickHouse.live(NOW).clock());

    assertThat(new ClickHouseWatchlistDataSource(live).describe().available()).isFalse();
  }

  @Test
  void topicSeriesFillsQuietBucketsWithZeroAndMarksCutOrOpenBucketsPartial() {
    clickHouse.answer(
        "sumMerge(post_count_state)",
        "{'label':'ai','bucket':'2026-11-10 10:00:00','posts':'7'}",
        "{'label':'ai','bucket':'2026-11-10 12:00:00','posts':3}");
    var source = new ClickHouseBr1DataSource(clickHouse.live(NOW));
    var query =
        Br1Query.parse(
            parameters(
                "kind",
                "topic",
                "from",
                "2026-11-10T09:30:00Z",
                "to",
                "2026-11-10T13:00:00Z",
                "bucket",
                "hour",
                "labels",
                "ai"),
            "series");

    var series = source.series(query, List.of("ai")).get(0);

    assertThat(series.name()).isEqualTo("AI");
    assertThat(series.total()).isEqualTo(10);
    assertThat(series.status()).isEqualTo("partial");
    assertThat(series.buckets())
        .extracting(bucket -> bucket.count() + ":" + bucket.status() + ":" + bucket.clipped())
        .containsExactly(
            "0:partial:true", "7:complete:false", "0:complete:false", "3:partial:false");
    var asked = clickHouse.lastAsked("sumMerge(post_count_state)");
    // A window cut inside an hour cannot use the hour rollup.
    assertThat(asked.sql()).contains("FROM topic_minute").contains("toStartOfHour(bucket_time)");
    assertThat(asked.parameters())
        .containsEntry("labels", "['ai']")
        .containsEntry("date_from", "2026-11-10 09:30:00")
        .containsEntry("date_to", "2026-11-10 13:00:00");
  }

  @Test
  void hashtagSeriesReadsTheHourRollupForWholeHoursAndRejectsUnknownLabels() {
    clickHouse.answer("SELECT DISTINCT tag", "{'label':'football'}");
    var source = new ClickHouseBr1DataSource(clickHouse.live(NOW));
    String[] window = {
      "kind",
      "hashtag",
      "from",
      "2026-11-09T00:00:00Z",
      "to",
      "2026-11-09T02:00:00Z",
      "bucket",
      "hour"
    };

    var labels = source.labels("hashtag");
    var series =
        source.series(
            Br1Query.parse(
                parameters(
                    "kind",
                    "hashtag",
                    "from",
                    window[3],
                    "to",
                    window[5],
                    "bucket",
                    "hour",
                    "labels",
                    "football"),
                "series"),
            List.of("football"));

    // A hashtag tracked in the past still has data, so it stays selectable.
    assertThat(labels)
        .extracting(label -> label.id() + "=" + label.name())
        .containsExactly("spark=#spark", "football=#football");
    assertThat(series.get(0).status()).isEqualTo("complete");
    assertThat(clickHouse.lastAsked("sumMerge(post_count_state)").sql()).contains("FROM tag_hour");
    assertNotFound(
        () ->
            source.series(
                Br1Query.parse(
                    parameters(
                        "kind", "hashtag", "from", window[3], "to", window[5], "bucket", "hour",
                        "labels", "nope"),
                    "series"),
                List.of("nope")),
        "LABEL_NOT_FOUND");
  }

  @Test
  void topicEvidencePagesCreatePostsNewestFirst() {
    clickHouse
        .answer("sumMerge(post_count_state)", "{'posts':'41'}")
        .answer(
            "SELECT record_uri, author_did",
            "{'record_uri':'at://a/app.bsky.feed.post/1','author_did':'did:plc:a',"
                + "'event_time':'2026-11-10 10:00:01.250000','text_raw':null,'lang':'en',"
                + "'labels':['ai','ml']}");
    var source = new ClickHouseBr1DataSource(clickHouse.live(NOW));
    var query =
        Br1Query.parse(
            parameters(
                "kind",
                "topic",
                "from",
                "2026-11-10T00:00:00Z",
                "to",
                "2026-11-10T12:00:00Z",
                "bucket",
                "hour",
                "label",
                "ai",
                "offset",
                "20",
                "limit",
                "20"),
            "evidence");

    var evidence = source.evidence(query, "ai", 20, 20);

    assertThat(evidence.total()).isEqualTo(41);
    // One row came back for a page of 20, so there is no further page whatever the total says.
    assertThat(evidence.has_more()).isFalse();
    var post = evidence.items().get(0);
    assertThat(post.event_time()).isEqualTo("2026-11-10T10:00:01.250Z");
    assertThat(post.text()).isNull();
    assertThat(post.label_ids()).containsExactly("ai", "ml");
    var asked = clickHouse.lastAsked("SELECT record_uri, author_did");
    assertThat(asked.sql())
        .contains("has(topic_ids, {label:String})")
        .contains("operation = 'create'");
    assertThat(asked.parameters()).containsEntry("offset", "20").containsEntry("limit", "21");
    // The total is read from the rollup, never counted over the normalized posts.
    assertThat(clickHouse.lastAsked("sumMerge(post_count_state)").sql())
        .contains("FROM topic_minute")
        .doesNotContain("post_changes");
  }

  @Test
  void watchlistSeriesAndEvidenceAreScopedToOneWatchlist() {
    clickHouse
        .answer("sumMerge(mention_count_state)", "{'bucket':'2026-11-10 10:00:00','mentions':'4'}")
        .answer(
            "FROM post_watchlist_checks",
            "{'record_uri':'at://a/app.bsky.feed.post/1','event_time':'2026-11-10 10:05:00.000000',"
                + "'keywords':['pulse']}")
        .answer(
            "FROM post_changes",
            "{'record_uri':'at://a/app.bsky.feed.post/1','author_did':'did:plc:a',"
                + "'text_raw':'pulse!','lang':'en'}");
    var source = new ClickHouseWatchlistDataSource(clickHouse.live(NOW));
    var window =
        parameters("from", "2026-11-10T10:00:00Z", "to", "2026-11-10T12:00:00Z", "bucket", "hour");

    var series = source.series(WatchlistQuery.series("brand", window));
    var evidence = source.evidence(WatchlistQuery.evidence("brand", window));

    assertThat(series.watchlist().name()).isEqualTo("Brand");
    assertThat(series.total()).isEqualTo(4);
    assertThat(series.status()).isEqualTo("complete");
    assertThat(evidence.total()).isEqualTo(4);
    assertThat(evidence.items().get(0).matched_keywords()).containsExactly("pulse");
    assertThat(evidence.items().get(0).text()).isEqualTo("pulse!");
    assertThat(evidence.items().get(0).author_did()).isEqualTo("did:plc:a");
    assertThat(evidence.has_more()).isFalse();
    assertThat(clickHouse.lastAsked("FROM post_watchlist_checks").parameters())
        .containsEntry("watchlist_id", "brand")
        .containsEntry("limit", "21");
    // Details of the listed posts are found by primary key, with no join over the whole window.
    var lookup = clickHouse.lastAsked("FROM post_changes");
    assertThat(lookup.sql()).contains("record_uri IN {record_uris:Array(String)}");
    assertThat(lookup.parameters()).containsEntry("record_uris", "['at://a/app.bsky.feed.post/1']");
    assertThat(clickHouse.lastAsked("FROM watchlist_minute").sql())
        .doesNotContain("post_watchlist_checks");
    assertNotFound(
        () -> source.series(WatchlistQuery.series("other", window)), "WATCHLIST_NOT_FOUND");
  }

  @Test
  void topPostsApplyWeightsInTheStatementAndTakePreviewsFromTheLookup() {
    String uri = "at://did:plc:a/app.bsky.feed.post/1";
    clickHouse.answer(
        "sumMergeIf(interaction_count_state",
        "{'subject_uri':'"
            + uri
            + "','likes':'5','reposts':2,'replies':1,'quotes':0,'score':'12'}");
    var looked = new java.util.ArrayList<List<String>>();
    var source =
        new ClickHouseTopPostsDataSource(
            clickHouse.live(NOW),
            uris -> {
              looked.add(uris);
              return Map.of(
                  uri,
                  new Preview(
                      "did:plc:a",
                      "Ann",
                      "ann.test",
                      "hello",
                      Instant.parse("2026-11-09T08:00:00Z")));
            });
    var query =
        TopPostsQuery.ranking(
            parameters(
                "from",
                "2026-11-10T00:00:00Z",
                "to",
                "2026-11-10T12:00:00Z",
                "scope",
                "topic",
                "label",
                "ai",
                "top_n",
                "5",
                "weight_reply",
                "5"));

    var ranking = source.ranking(query);

    var post = ranking.items().get(0);
    assertThat(post.score()).isEqualTo(5 + 2 + 5);
    assertThat(post.preview_status()).isEqualTo("available");
    assertThat(post.preview().author_did()).isEqualTo("did:plc:a");
    assertThat(post.preview().handle()).isEqualTo("ann.test");
    assertThat(post.preview().text()).isEqualTo("hello");
    assertThat(looked).containsExactly(List.of(uri));
    // The normalized interaction table is not read for previews.
    assertThat(clickHouse.asked).noneMatch(asked -> asked.sql().contains("interaction_changes"));
    var unresolved =
        new ClickHouseTopPostsDataSource(clickHouse.live(NOW), uris -> Map.of()).ranking(query);
    assertThat(unresolved.items().get(0).preview_status()).isEqualTo("missing");
    assertThat(unresolved.items().get(0).preview()).isNull();
    var asked = clickHouse.lastAsked("sumMergeIf(interaction_count_state");
    assertThat(asked.sql())
        .contains("FROM post_interaction_by_topic_hour")
        .contains("topic_id = {label:String}");
    assertThat(asked.parameters())
        .containsEntry("weight_reply", "5")
        .containsEntry("weight_like", "1")
        .containsEntry("label", "ai")
        .containsEntry("top_n", "5");
    assertNotFound(
        () ->
            source.ranking(
                TopPostsQuery.ranking(
                    parameters(
                        "from",
                        "2026-11-10T00:00:00Z",
                        "to",
                        "2026-11-10T12:00:00Z",
                        "scope",
                        "hashtag",
                        "label",
                        "nope"))),
        "LABEL_NOT_FOUND");
  }

  @Test
  void aPostWithoutInteractionsInTheWindowIsNotFound() {
    var source = new ClickHouseTopPostsDataSource(clickHouse.live(NOW), uris -> Map.of());
    String uri = "at://did:plc:a/app.bsky.feed.post/1";
    assertNotFound(
        () ->
            source.detail(
                TopPostsQuery.detail(
                    parameters(
                        "from",
                        "2026-11-10T00:00:00Z",
                        "to",
                        "2026-11-10T12:00:00Z",
                        "subject_uri",
                        uri)),
                uri),
        "POST_NOT_FOUND");
  }

  @Test
  void languageComparisonKeepsUnselectedLanguagesInTheUnknownShare() {
    clickHouse.answer(
        "uniqExactMerge(active_post_count_state) AS active_post_count,",
        "{'lang':'en','new_post_count':'10','active_post_count':'20','active_authors':'8',"
            + "'interaction_count':'30','posts_with_response':'5'}",
        "{'lang':'unknown','new_post_count':'2','active_post_count':'5','active_authors':'2',"
            + "'interaction_count':'1','posts_with_response':'0'}");
    var source = new ClickHouseLanguageDataSource(clickHouse.live(NOW));
    var query =
        LanguageQuery.comparison(
            parameters(
                "from",
                "2026-11-10T00:00:00Z",
                "to",
                "2026-11-10T12:00:00Z",
                "langs",
                "vi",
                "langs",
                "en"));

    var comparison = source.compare(query);

    assertThat(comparison.rows())
        .extracting(row -> row.lang() + ":" + row.row_status())
        .containsExactly("en:observed", "vi:no_activity");
    assertThat(comparison.rows().get(0).avg_interaction_per_active_post()).isEqualTo(1.5);
    assertThat(comparison.rows().get(0).response_rate()).isEqualTo(0.25);
    assertThat(comparison.rows().get(1).response_rate()).isNull();
    assertThat(comparison.unknown_share().all_language_active_post_count()).isEqualTo(25);
    assertThat(comparison.unknown_share().value()).isEqualTo(0.2);
    assertThat(comparison.top_hashtags_status()).isEqualTo("select_language");
  }

  @Test
  void topHashtagsAreUnsupportedForATopicInsteadOfUnfiltered() {
    var source = new ClickHouseLanguageDataSource(clickHouse.live(NOW));
    var query =
        LanguageQuery.topHashtags(
            parameters(
                "from",
                "2026-11-10T00:00:00Z",
                "to",
                "2026-11-10T12:00:00Z",
                "lang",
                "en",
                "scope",
                "topic",
                "label",
                "ai"));

    var result = source.topHashtags(query);

    assertThat(result.top_hashtags()).isNull();
    assertThat(result.top_hashtags_status()).isEqualTo("unsupported_for_topic");
    assertThat(clickHouse.asked).noneMatch(asked -> asked.sql().contains("language_hashtag"));
  }

  @Test
  void authorRankingOrdersByTheChosenMetricAndSeriesNeedsActivity() {
    clickHouse.answer(
        "ORDER BY distinct_engagers DESC",
        "{'author_did':'did:plc:a','new_post_count':'1','interaction_count':'9',"
            + "'distinct_engagers':'7'}");
    var source = new ClickHouseAuthorDataSource(clickHouse.live(NOW));
    String[] window = {"2026-11-10T00:00:00Z", "2026-11-10T12:00:00Z"};

    var ranking =
        source.ranking(
            AuthorQuery.ranking(
                parameters(
                    "topic_id",
                    "ai",
                    "from",
                    window[0],
                    "to",
                    window[1],
                    "metric",
                    "distinct_engagers",
                    "top_n",
                    "5")));

    assertThat(ranking.items().get(0).distinct_engagers()).isEqualTo(7);
    assertThat(clickHouse.lastAsked("ORDER BY").sql()).contains("FROM author_topic_hour");
    assertNotFound(
        () ->
            source.series(
                AuthorQuery.series(
                    parameters(
                        "topic_id",
                        "ai",
                        "from",
                        window[0],
                        "to",
                        window[1],
                        "author_did",
                        "did:plc:quiet"))),
        "AUTHOR_NOT_FOUND");
    assertNotFound(
        () ->
            source.ranking(
                AuthorQuery.ranking(
                    parameters("topic_id", "nope", "from", window[0], "to", window[1]))),
        "TOPIC_NOT_FOUND");
  }

  @Test
  void activityHoursKeepCountsButNeverClaimCoverage() {
    clickHouse.answer(
        "FROM topic_hour",
        "{'bucket_time':'2026-11-03 05:00:00','new_post_count':'6','interaction_count':'11'}");
    var source = new ClickHouseActivityHourDataSource(clickHouse.live(NOW));
    var query =
        ActivityHourQuery.heatmap(
            parameters(
                "kind",
                "topic",
                "value",
                "ai",
                "from",
                "2026-11-03T00:00:00Z",
                "to",
                "2026-11-10T00:00:00Z",
                "timezone",
                "UTC"));

    var snapshot = source.load(query);

    assertThat(snapshot.hours()).hasSize(168);
    assertThat(snapshot.hours()).allMatch(hour -> hour.status().equals("unknown"));
    assertThat(snapshot.hours()).allMatch(hour -> hour.reason().equals("COVERAGE_UNKNOWN"));
    assertThat(snapshot.hours().get(5).posts()).isEqualTo(6);
    assertThat(snapshot.hours().get(5).interactions()).isEqualTo(11);
    assertThat(clickHouse.lastAsked("FROM topic_hour").parameters()).containsEntry("value", "ai");
  }
}
