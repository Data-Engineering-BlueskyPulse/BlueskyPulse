package vn.blueskypulse.backend.modules.analytics.clickhouse;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Clock;
import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import vn.blueskypulse.backend.modules.activityhours.service.ActivityHourQuery;
import vn.blueskypulse.backend.modules.activityhours.service.ClickHouseActivityHourDataSource;
import vn.blueskypulse.backend.modules.authors.service.AuthorQuery;
import vn.blueskypulse.backend.modules.authors.service.ClickHouseAuthorDataSource;
import vn.blueskypulse.backend.modules.br1.service.Br1Query;
import vn.blueskypulse.backend.modules.br1.service.ClickHouseBr1DataSource;
import vn.blueskypulse.backend.modules.catalogue.repository.CatalogueRepository;
import vn.blueskypulse.backend.modules.languages.service.ClickHouseLanguageDataSource;
import vn.blueskypulse.backend.modules.languages.service.LanguageQuery;
import vn.blueskypulse.backend.modules.posts.service.AppViewPostPreviews;
import vn.blueskypulse.backend.modules.posts.service.ClickHouseTopPostsDataSource;
import vn.blueskypulse.backend.modules.posts.service.TopPostsQuery;
import vn.blueskypulse.backend.modules.watchlist.service.ClickHouseWatchlistDataSource;
import vn.blueskypulse.backend.modules.watchlist.service.WatchlistQuery;

/**
 * Opt-in: runs every live source against a real ClickHouse and the real shared catalogue, read
 * only. The name keeps it out of the default suite; start it with {@code -Dtest=LiveSourcesCheck},
 * APP_CLICKHOUSE_TESTS=1 and the APP_CLICKHOUSE_* / APP_DB_* variables. It proves that each
 * statement is accepted and maps to the response shape, not that the stored numbers are right.
 */
@EnabledIfEnvironmentVariable(named = "APP_CLICKHOUSE_TESTS", matches = "1")
class LiveSourcesCheck {
  private final LiveAnalytics live = connect();

  private static LiveAnalytics connect() {
    var settings =
        new ClickHouseSettings(
            System.getenv("APP_CLICKHOUSE_URL"),
            System.getenv().getOrDefault("APP_CLICKHOUSE_DB", "bluesky"),
            System.getenv("APP_CLICKHOUSE_USER"),
            System.getenv("APP_CLICKHOUSE_PASSWORD"),
            Duration.ofSeconds(3),
            Duration.ofSeconds(15));
    var postgres =
        new DriverManagerDataSource(
            System.getenv("APP_DB_URL"),
            System.getenv("APP_DB_USERNAME"),
            System.getenv("APP_DB_PASSWORD"));
    return new LiveAnalytics(
        new HttpClickHouseClient(settings, new ObjectMapper()),
        new CatalogueRepository(JdbcClient.create(postgres)),
        Clock.systemUTC());
  }

  private static MultiValueMap<String, String> parameters(String... pairs) {
    var parameters = new LinkedMultiValueMap<String, String>();
    for (int index = 0; index < pairs.length; index += 2)
      parameters.add(pairs[index], pairs[index + 1]);
    return parameters;
  }

  /** The last three stored days, cut inside an hour so the minute rollups are read as well. */
  private String[] window(SourceBounds.Range range, boolean wholeHours) {
    var to = range.to().truncatedTo(java.time.temporal.ChronoUnit.HOURS);
    var from = to.minus(Duration.ofDays(3));
    return wholeHours
        ? new String[] {from.toString(), to.toString()}
        : new String[] {from.plusSeconds(1800).toString(), to.minusSeconds(900).toString()};
  }

  @Test
  void topicsAndHashtags() {
    var source = new ClickHouseBr1DataSource(live);
    var described = source.describe();
    assertThat(described.available()).isTrue();
    var range = new SourceBounds.Range(described.from(), described.to());
    for (String kind : List.of("topic", "hashtag")) {
      var labels = source.labels(kind);
      System.out.println("br1 " + kind + " labels=" + labels);
      if (labels.isEmpty()) continue;
      String label = labels.get(0).id();
      for (boolean wholeHours : List.of(true, false)) {
        String[] bounds = window(range, wholeHours);
        var series =
            source.series(
                Br1Query.parse(
                    parameters(
                        "kind", kind, "from", bounds[0], "to", bounds[1], "bucket", "hour",
                        "labels", label),
                    "series"),
                List.of(label));
        var top =
            source.top(
                Br1Query.parse(
                    parameters(
                        "kind", kind, "from", bounds[0], "to", bounds[1], "bucket", "hour", "top_n",
                        "5"),
                    "top"),
                5);
        var evidence =
            source.evidence(
                Br1Query.parse(
                    parameters(
                        "kind", kind, "from", bounds[0], "to", bounds[1], "bucket", "hour", "label",
                        label),
                    "evidence"),
                label,
                0,
                20);
        System.out.println(
            "br1 "
                + kind
                + " whole="
                + wholeHours
                + " total="
                + series.get(0).total()
                + " status="
                + series.get(0).status()
                + " top="
                + top
                + " evidence="
                + evidence.total()
                + "/"
                + evidence.items().size());
        // Not asserted equal: the rollup and the post table are known to disagree by a few
        // rows on this data (feature 15), which is a pipeline fault outside these sources.
      }
    }
  }

  @Test
  void watchlists() {
    var source = new ClickHouseWatchlistDataSource(live);
    var described = source.describe();
    assertThat(described.available()).isTrue();
    var range = new SourceBounds.Range(described.from(), described.to());
    System.out.println("watchlists=" + source.catalogue());
    for (var watchlist : source.catalogue())
      for (boolean wholeHours : List.of(true, false)) {
        String[] bounds = window(range, wholeHours);
        var query =
            WatchlistQuery.evidence(
                watchlist.id(), parameters("from", bounds[0], "to", bounds[1], "bucket", "hour"));
        var series = source.series(query);
        var evidence = source.evidence(query);
        System.out.println(
            "watchlist "
                + watchlist.id()
                + " whole="
                + wholeHours
                + " total="
                + series.total()
                + " evidence="
                + evidence.total()
                + " first="
                + (evidence.items().isEmpty() ? null : evidence.items().get(0)));
        assertThat(evidence.total()).isEqualTo(series.total());
      }
  }

  @Test
  void topPosts() {
    var source =
        new ClickHouseTopPostsDataSource(
            live,
            new AppViewPostPreviews(
                "https://public.api.bsky.app",
                Duration.ofSeconds(4),
                Duration.ofMinutes(10),
                new ObjectMapper(),
                Clock.systemUTC()));
    var described = source.describe();
    assertThat(described.available()).isTrue();
    var range = new SourceBounds.Range(described.from(), described.to());
    var catalogue = source.catalogue();
    System.out.println("posts catalogue=" + catalogue);
    for (boolean wholeHours : List.of(true, false)) {
      String[] bounds = window(range, wholeHours);
      var all =
          source.ranking(
              TopPostsQuery.ranking(
                  parameters(
                      "from", bounds[0], "to", bounds[1], "top_n", "5", "weight_reply", "3")));
      System.out.println("posts all whole=" + wholeHours + " " + all.items());
      if (!all.items().isEmpty()) {
        var first = all.items().get(0);
        var detail =
            source.detail(
                TopPostsQuery.detail(
                    parameters(
                        "from",
                        bounds[0],
                        "to",
                        bounds[1],
                        "subject_uri",
                        first.subject_uri(),
                        "weight_reply",
                        "3")),
                first.subject_uri());
        assertThat(detail.item().score()).isEqualTo(first.score());
        assertThat(detail.contributions().total()).isEqualTo(first.score());
      }
      if (!catalogue.topics().isEmpty())
        System.out.println(
            "posts topic "
                + source
                    .ranking(
                        TopPostsQuery.ranking(
                            parameters(
                                "from",
                                bounds[0],
                                "to",
                                bounds[1],
                                "scope",
                                "topic",
                                "label",
                                catalogue.topics().get(0).id())))
                    .items()
                    .size());
      if (!catalogue.hashtags().isEmpty())
        System.out.println(
            "posts hashtag "
                + source
                    .ranking(
                        TopPostsQuery.ranking(
                            parameters(
                                "from",
                                bounds[0],
                                "to",
                                bounds[1],
                                "scope",
                                "hashtag",
                                "label",
                                catalogue.hashtags().get(0).id())))
                    .items()
                    .size());
    }
  }

  @Test
  void languages() {
    var source = new ClickHouseLanguageDataSource(live);
    var described = source.describe();
    assertThat(described.available()).isTrue();
    var range = new SourceBounds.Range(described.from(), described.to());
    var catalogue = source.catalogue();
    System.out.println(
        "languages=" + catalogue.languages().size() + " topics=" + catalogue.topics());
    for (boolean wholeHours : List.of(true, false)) {
      String[] bounds = window(range, wholeHours);
      var all = parameters("from", bounds[0], "to", bounds[1], "langs", "en", "langs", "zz");
      var comparison = source.compare(LanguageQuery.comparison(all));
      var series = source.series(LanguageQuery.comparison(all));
      System.out.println(
          "languages whole="
              + wholeHours
              + " "
              + comparison.rows()
              + " share="
              + comparison.unknown_share()
              + " buckets="
              + series.series().get(0).buckets().size());
      long hourly =
          series.series().stream()
              .filter(language -> language.lang().equals("en"))
              .flatMap(language -> language.buckets().stream())
              .mapToLong(bucket -> bucket.new_post_count())
              .sum();
      assertThat(hourly)
          .isEqualTo(
              comparison.rows().stream()
                  .filter(row -> row.lang().equals("en"))
                  .findFirst()
                  .orElseThrow()
                  .new_post_count());
      System.out.println(
          "top hashtags "
              + source
                  .topHashtags(
                      LanguageQuery.topHashtags(
                          parameters("from", bounds[0], "to", bounds[1], "lang", "en")))
                  .top_hashtags());
      if (!catalogue.topics().isEmpty()) {
        var topic =
            parameters(
                "from",
                bounds[0],
                "to",
                bounds[1],
                "langs",
                "en",
                "scope",
                "topic",
                "label",
                catalogue.topics().get(0).id());
        System.out.println(
            "languages topic " + source.compare(LanguageQuery.comparison(topic)).rows());
        source.series(LanguageQuery.comparison(topic));
      }
    }
  }

  @Test
  void authors() {
    var source = new ClickHouseAuthorDataSource(live);
    var described = source.describe();
    assertThat(described.available()).isTrue();
    var range = new SourceBounds.Range(described.from(), described.to());
    System.out.println("author topics=" + source.catalogue());
    for (var topic : source.catalogue().topics())
      for (boolean wholeHours : List.of(true, false)) {
        String[] bounds = window(range, wholeHours);
        for (String metric : List.of("new_post_count", "interaction_count", "distinct_engagers")) {
          var ranking =
              source.ranking(
                  AuthorQuery.ranking(
                      parameters(
                          "topic_id",
                          topic.id(),
                          "from",
                          bounds[0],
                          "to",
                          bounds[1],
                          "metric",
                          metric,
                          "top_n",
                          "5")));
          System.out.println("authors " + topic.id() + " " + metric + " " + ranking.items());
          if (ranking.items().isEmpty()) continue;
          var first = ranking.items().get(0);
          var series =
              source.series(
                  AuthorQuery.series(
                      parameters(
                          "topic_id",
                          topic.id(),
                          "from",
                          bounds[0],
                          "to",
                          bounds[1],
                          "author_did",
                          first.author_did())));
          assertThat(series.totals().interaction_count()).isEqualTo(first.interaction_count());
          assertThat(series.buckets().stream().mapToLong(b -> b.new_post_count()).sum())
              .isEqualTo(first.new_post_count());
        }
      }
  }

  @Test
  void activityHours() {
    var source = new ClickHouseActivityHourDataSource(live);
    var described = source.describe();
    assertThat(described.available()).isTrue();
    var to = described.to().truncatedTo(java.time.temporal.ChronoUnit.HOURS);
    var from = to.minus(Duration.ofDays(7));
    var catalogue = source.catalogue();
    var scopes = new java.util.ArrayList<String[]>();
    scopes.add(new String[] {"all", null});
    if (!catalogue.languages().isEmpty())
      scopes.add(new String[] {"language", catalogue.languages().get(0).id()});
    if (!catalogue.topics().isEmpty())
      scopes.add(new String[] {"topic", catalogue.topics().get(0).id()});
    if (!catalogue.hashtags().isEmpty())
      scopes.add(new String[] {"hashtag", catalogue.hashtags().get(0).id()});
    for (String[] scope : scopes) {
      var parameters =
          parameters(
              "kind", scope[0], "from", from.toString(), "to", to.toString(), "timezone", "UTC");
      if (scope[1] != null) parameters.add("value", scope[1]);
      var snapshot = source.load(ActivityHourQuery.heatmap(parameters));
      assertThat(snapshot.hours()).hasSize(168);
      System.out.println(
          "hours "
              + scope[0]
              + "="
              + scope[1]
              + " posts="
              + snapshot.hours().stream().mapToLong(hour -> hour.posts()).sum()
              + " interactions="
              + snapshot.hours().stream().mapToLong(hour -> hour.interactions()).sum());
    }
  }
}
