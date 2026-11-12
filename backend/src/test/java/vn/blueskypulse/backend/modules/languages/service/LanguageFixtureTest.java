package vn.blueskypulse.backend.modules.languages.service;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.json.JsonMapper;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsWindow;
import vn.blueskypulse.backend.modules.languages.dto.LanguageAnalyticsDtos.*;
import vn.blueskypulse.backend.modules.languages.service.FixtureLanguageDataSource.Dataset;
import vn.blueskypulse.backend.modules.languages.service.FixtureLanguageDataSource.Event;

class LanguageFixtureTest {
  final FixtureLanguageDataSource source =
      new FixtureLanguageDataSource(JsonMapper.builder().findAndAddModules().build());

  LanguageQuery query(String from, String to, String scope, String label) {
    var values = LanguageQueryTest.parameters();
    values.set("from", "2026-11-01T" + from + ":00Z");
    values.set("to", "2026-11-01T" + to + ":00Z");
    values.set("scope", scope);
    if (label != null) values.set("label", label);
    values.add("langs", "unknown");
    values.add("langs", "fr");
    return LanguageQuery.comparison(values);
  }

  @Test
  void countsWholeWindowSetsRatherThanAddingHourlyDistincts() {
    var result = source.compare(query("00:00", "02:00", "all", null));
    var en = result.rows().getFirst();
    assertThat(en.active_post_count()).isEqualTo(3);
    assertThat(en.active_authors()).isEqualTo(2);
    assertThat(en.posts_with_response()).isEqualTo(2);
    assertThat(result.unknown_share().value()).isEqualTo(.2);
    assertThat(result.rows().getLast().response_rate()).isNull();
  }

  @Test
  void keepsExactClippedBoundariesAndExcludesRightBoundary() {
    var query = query("00:30", "01:30", "all", null);
    var en = source.compare(query).rows().getFirst();
    assertThat(en.new_post_count()).isEqualTo(1);
    assertThat(en.interaction_count()).isEqualTo(2);
    assertThat(en.active_authors()).isEqualTo(1);
    assertThat(en.posts_with_response()).isEqualTo(1);
    var series = source.series(query).series();
    for (var lang : series) {
      assertThat(lang.buckets()).hasSize(2);
      assertThat(lang.buckets().getFirst().from()).isEqualTo(query.window().from());
      assertThat(lang.buckets().getLast().to()).isEqualTo(query.window().to());
      assertThat(lang.buckets()).allMatch(bucket -> bucket.clipped());
    }
    assertThat(source.compare(query).unknown_share().value()).isCloseTo(1.0 / 3, within(1e-12));
  }

  @Test
  void distinguishesDefaultWindowTopicZeroAndUndefinedDenominator() {
    var day = query("00:00", "02:00", "all", null);
    day =
        new LanguageQuery(
            new AnalyticsWindow(
                day.window().from(), Instant.parse("2026-11-02T00:00:00Z"), "hour", "UTC"),
            day.scope(),
            day.label(),
            day.langs(),
            10);
    var en = source.compare(day).rows().getFirst();
    assertThat(en.new_post_count()).isEqualTo(3);
    assertThat(en.active_post_count()).isEqualTo(4);
    assertThat(en.interaction_count()).isEqualTo(4);
    assertThat(source.compare(day).unknown_share().value()).isCloseTo(1.0 / 6, within(1e-12));
    var news =
        source.compare(query("00:00", "02:00", "topic", "news")).rows().stream()
            .filter(row -> row.lang().equals("en"))
            .findFirst()
            .orElseThrow();
    assertThat(news.response_rate()).isZero();
    assertThat(news.active_authors()).isEqualTo(1);
    assertThat(source.compare(query("03:00", "04:00", "all", null)).unknown_share().value())
        .isNull();
  }

  @Test
  void rejectsOutOfBoundsAndReturnsDistinctHashtagsOnlyForAllScope() {
    var values = LanguageQueryTest.parameters();
    values.set("from", "2026-10-25T23:30:00Z");
    values.set("to", "2026-10-26T01:00:00Z");
    assertThatThrownBy(() -> source.compare(LanguageQuery.comparison(values)))
        .isInstanceOfSatisfying(
            ApiException.class,
            error -> assertThat(error.code()).isEqualTo("FIXTURE_WINDOW_OUT_OF_RANGE"));
    var all = source.topHashtags(query("00:00", "02:00", "all", null));
    assertThat(all.top_hashtags().getFirst().active_post_count()).isEqualTo(2);
    assertThat(source.topHashtags(query("00:00", "02:00", "topic", "tech")).top_hashtags())
        .isNull();
  }

  @Test
  void keepsSelfResponsesDistinctAndNormalizesBlankPostLanguage() {
    var from = Instant.parse("2026-11-01T00:00:00Z");
    var to = from.plusSeconds(7200);
    var catalogue =
        new Catalogue(
            List.of(
                new Language("en", "English"),
                new Language("unknown", "Unknown"),
                new Language("fr", "French")),
            List.of());
    var events =
        List.of(
            new FixtureLanguageDataSource.Event(
                "post", "p", "author", null, "en", "post", "create", from, List.of(), List.of()),
            new FixtureLanguageDataSource.Event(
                "reply",
                "p",
                "author",
                "author",
                "en",
                "reply",
                "create",
                from.plusSeconds(60),
                List.of(),
                List.of()),
            new FixtureLanguageDataSource.Event(
                "quote",
                "p",
                "author",
                "author",
                "en",
                "quote",
                "create",
                from.plusSeconds(3600),
                List.of(),
                List.of()),
            new FixtureLanguageDataSource.Event(
                "blank", "other", "author", null, " ", "post", "create", from, List.of(),
                List.of()));
    var custom =
        new FixtureLanguageDataSource(
            new FixtureLanguageDataSource.Dataset("test", from, to, catalogue, events));
    var rows = custom.compare(query("00:00", "02:00", "all", null)).rows();
    assertThat(rows.getFirst().posts_with_response()).isEqualTo(1);
    assertThat(rows.getFirst().interaction_count()).isEqualTo(2);
    assertThat(rows.getFirst().active_authors()).isEqualTo(1);
    assertThat(
            rows.stream()
                .filter(row -> row.lang().equals("unknown"))
                .findFirst()
                .orElseThrow()
                .active_authors())
        .isEqualTo(1);
  }

  @Test
  void rejectsConflictingTargetAuthorsAndLanguages() throws Exception {
    var dataset = loadDataset();
    var original = dataset.events().getFirst();
    for (var conflicting :
        List.of(
            copyTarget(original, "different-author", original.lang()),
            copyTarget(original, original.author_did(), "vi"))) {
      var events = new ArrayList<>(dataset.events());
      events.add(conflicting);
      assertThatThrownBy(
              () ->
                  new FixtureLanguageDataSource(
                      new Dataset(
                          dataset.id(), dataset.from(), dataset.to(), dataset.catalogue(), events)))
          .isInstanceOf(IllegalStateException.class)
          .hasMessage("Invalid fixture language event");
    }
  }

  @Test
  void snapshotsMutableCatalogueAndEventLists() throws Exception {
    var dataset = loadDataset();
    var languages = new ArrayList<>(dataset.catalogue().languages());
    var topics = new ArrayList<>(dataset.catalogue().topics());
    var events = new ArrayList<>(dataset.events());
    var snapshot =
        new FixtureLanguageDataSource(
            new Dataset(
                dataset.id(),
                dataset.from(),
                dataset.to(),
                new Catalogue(languages, topics),
                events));
    languages.clear();
    topics.clear();
    events.clear();
    assertThat(snapshot.compare(query("00:00", "02:00", "all", null)))
        .isEqualTo(source.compare(query("00:00", "02:00", "all", null)));
  }

  private Dataset loadDataset() throws Exception {
    try (var stream = new ClassPathResource("fixtures/language-demo-v1.json").getInputStream()) {
      return JsonMapper.builder().findAndAddModules().build().readValue(stream, Dataset.class);
    }
  }

  private Event copyTarget(Event event, String author, String lang) {
    return new Event(
        "conflict",
        event.post_uri(),
        author,
        event.actor_did(),
        lang,
        event.type(),
        event.operation(),
        event.event_time(),
        event.topics(),
        event.hashtags());
  }
}
