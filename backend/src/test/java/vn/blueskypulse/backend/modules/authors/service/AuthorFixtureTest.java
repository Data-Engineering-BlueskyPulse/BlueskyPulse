package vn.blueskypulse.backend.modules.authors.service;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.json.JsonMapper;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.authors.service.FixtureAuthorDataSource.*;

class AuthorFixtureTest {
  final FixtureAuthorDataSource source =
      new FixtureAuthorDataSource(JsonMapper.builder().findAndAddModules().build());

  AuthorQuery query(String from, String to, String metric) {
    var values = AuthorQueryTest.parameters();
    values.set("from", "2026-11-01T" + from + ":00Z");
    values.set("to", "2026-11-01T" + to + ":00Z");
    values.set("metric", metric);
    return AuthorQuery.ranking(values);
  }

  AuthorQuery activity(AuthorQuery query, String did) {
    return new AuthorQuery(query.window(), query.topicId(), null, 0, did);
  }

  @Test
  void ranksRecipientCountsAndMergesActorsAcrossHoursBeforeTopN() {
    var query = query("00:00", "02:00", "interaction_count");
    var rows = source.ranking(query).items();
    assertThat(rows)
        .extracting(row -> row.author_did())
        .containsExactly("did:plc:d", "did:plc:a", "did:plc:b");
    assertThat(rows.getFirst().new_post_count()).isZero();
    assertThat(rows.getFirst().interaction_count()).isEqualTo(4);
    assertThat(rows.getFirst().distinct_engagers()).isEqualTo(1);
    assertThat(rows.get(1).new_post_count()).isEqualTo(2);
    assertThat(rows.get(1).interaction_count()).isEqualTo(3);
    assertThat(rows.get(1).distinct_engagers()).isEqualTo(2);
    for (String metric : List.of("new_post_count", "distinct_engagers"))
      assertThat(source.ranking(query("00:00", "02:00", metric)).items())
          .extracting(row -> row.author_did())
          .containsExactly("did:plc:a", "did:plc:b", "did:plc:d");
    var series = source.series(activity(query, "did:plc:d"));
    assertThat(series.buckets())
        .extracting(bucket -> bucket.interaction_count())
        .containsExactly(1L, 3L);
    assertThat(series.totals().distinct_engagers()).isEqualTo(1);
  }

  @Test
  void keepsDefaultDayAndExactClippedWindowSeparate() {
    var values = AuthorQueryTest.parameters();
    values.set("from", "2026-11-01T00:00:00Z");
    values.set("to", "2026-11-02T00:00:00Z");
    var rows = source.ranking(AuthorQuery.ranking(values)).items();
    assertThat(rows)
        .extracting(row -> row.author_did())
        .containsExactly("did:plc:a", "did:plc:d", "did:plc:b", "did:plc:e");
    assertThat(rows.getFirst().interaction_count()).isEqualTo(4);
    assertThat(rows.getFirst().distinct_engagers()).isEqualTo(3);
    var clipped = query("00:30", "01:30", "interaction_count");
    var series = source.series(activity(clipped, "did:plc:a"));
    assertThat(source.ranking(clipped).items()).hasSize(1);
    assertThat(series.totals().new_post_count()).isEqualTo(1);
    assertThat(series.buckets()).allMatch(bucket -> bucket.clipped());
    assertThat(series.buckets().getFirst().from()).isEqualTo(clipped.window().from());
    assertThat(series.buckets().getLast().to()).isEqualTo(clipped.window().to());
  }

  @Test
  void excludesSelfOnlyAndInactiveAuthorsAndRejectsOutOfBounds() {
    var query = query("00:00", "02:00", "interaction_count");
    assertThatThrownBy(() -> source.series(activity(query, "did:plc:g")))
        .isInstanceOfSatisfying(
            ApiException.class, error -> assertThat(error.code()).isEqualTo("AUTHOR_NOT_FOUND"));
    var values = AuthorQueryTest.parameters();
    values.set("topic_id", "quiet");
    assertThat(source.ranking(AuthorQuery.ranking(values)).items()).isEmpty();
    values.set("from", "2026-10-25T23:00:00Z");
    values.set("to", "2026-10-26T01:00:00Z");
    assertThatThrownBy(() -> source.ranking(AuthorQuery.ranking(values)))
        .isInstanceOfSatisfying(
            ApiException.class,
            error -> assertThat(error.code()).isEqualTo("FIXTURE_WINDOW_OUT_OF_RANGE"));
  }

  @Test
  void sortsAllCandidatesBeforeLimitAndLooksUpActiveAuthorOutsideTopN() {
    var events = new ArrayList<Event>();
    var from = Instant.parse("2026-11-01T00:00:00Z");
    for (int index = 0; index < 22; index++) {
      String did = String.format("did:plc:author%02d", index);
      for (int post = 0; post <= index; post++)
        events.add(
            new Event(
                index + "-" + post,
                "post-" + index + "-" + post,
                did,
                null,
                "post",
                "create",
                from,
                List.of("tech")));
    }
    var dataset =
        new Dataset("synthetic", from, from.plusSeconds(7200), source.catalogue(), events);
    var custom = new FixtureAuthorDataSource(dataset);
    var original = query("00:00", "02:00", "new_post_count");
    var limited = new AuthorQuery(original.window(), "tech", "new_post_count", 5, null);
    assertThat(custom.ranking(limited).items()).hasSize(5);
    assertThat(custom.ranking(limited).items().getFirst().author_did())
        .isEqualTo("did:plc:author21");
    assertThat(custom.series(activity(limited, "did:plc:author00")).totals().new_post_count())
        .isEqualTo(1);
  }

  @Test
  void snapshotsInputsAndRejectsConflictingTargetIdentity() throws Exception {
    Dataset data;
    try (var input = new ClassPathResource("fixtures/authors-demo-v1.json").getInputStream()) {
      data = JsonMapper.builder().findAndAddModules().build().readValue(input, Dataset.class);
    }
    var events = new ArrayList<>(data.events());
    var frozen =
        new FixtureAuthorDataSource(
            new Dataset(data.id(), data.from(), data.to(), data.catalogue(), events));
    events.clear();
    assertThat(frozen.ranking(query("00:00", "02:00", "interaction_count")))
        .isEqualTo(source.ranking(query("00:00", "02:00", "interaction_count")));
    var event = data.events().getFirst();
    events.add(event);
    events.add(
        new Event(
            "conflict",
            event.post_uri(),
            "did:plc:other",
            null,
            "post",
            "create",
            event.event_time(),
            event.topics()));
    assertThatThrownBy(
            () ->
                new FixtureAuthorDataSource(
                    new Dataset(data.id(), data.from(), data.to(), data.catalogue(), events)))
        .isInstanceOf(IllegalStateException.class);
  }
}
