package vn.blueskypulse.backend.modules.posts.service;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import vn.blueskypulse.backend.modules.posts.dto.TopPostsDtos.*;

class TopPostsFixtureTest {
  final ObjectMapper mapper = new ObjectMapper().findAndRegisterModules();

  TopPostsQuery query() {
    return TopPostsQuery.ranking(TopPostsQueryTest.parameters());
  }

  @Test
  void pinsTwoHourOracleSelfEventsOldSubjectsAndExclusiveBoundary() {
    var source = new FixtureTopPostsDataSource(mapper);
    var ranking = source.ranking(query());
    assertThat(ranking.items()).extracting(RankedPost::score).containsExactly(6L, 4L, 2L, 2L);
    assertThat(ranking.items().get(0).likes()).isEqualTo(3);
    assertThat(ranking.items().get(1).preview().post_created_at())
        .isBefore(query().window().from());
    assertThat(ranking.items().get(2).subject_uri())
        .isLessThan(ranking.items().get(3).subject_uri());
    assertThat(ranking.items().get(3).preview_status()).isEqualTo("partial");
    var parameters = TopPostsQueryTest.parameters();
    parameters.set("to", "2026-11-02T00:00:00Z");
    assertThat(source.ranking(TopPostsQuery.ranking(parameters)).items())
        .extracting(RankedPost::score)
        .containsExactly(6L, 5L, 2L, 2L);
  }

  @Test
  void reweightsFrozenScopeMatchesAndRetainsZeroScoreCandidates() {
    var source = new FixtureTopPostsDataSource(mapper);
    var parameters = TopPostsQueryTest.parameters();
    parameters.set("weight_like", "0");
    parameters.set("weight_repost", "3");
    parameters.set("weight_reply", "1");
    parameters.set("weight_quote", "0");
    assertThat(source.ranking(TopPostsQuery.ranking(parameters)).items())
        .extracting(RankedPost::score)
        .containsExactly(9L, 4L, 2L, 2L);
    parameters.set("scope", "topic");
    parameters.set("label", "tech");
    assertThat(source.ranking(TopPostsQuery.ranking(parameters)).items()).hasSize(2);
    var onlyLike = TopPostsQueryTest.parameters();
    onlyLike.set("weight_repost", "0");
    onlyLike.set("weight_reply", "0");
    onlyLike.set("weight_quote", "0");
    assertThat(source.ranking(TopPostsQuery.ranking(onlyLike)).items())
        .extracting(RankedPost::score)
        .containsExactly(3L, 1L, 0L, 0L);
  }

  @Test
  void scoresEveryCandidateBeforeLimitingAndDetailsIgnoreTopN() {
    var posts = new ArrayList<FixtureTopPostsDataSource.Subject>();
    var events = new ArrayList<FixtureTopPostsDataSource.Interaction>();
    for (int index = 0; index < 7; index++) {
      String uri = "at://did:plc:test/app.bsky.feed.post/p" + index;
      posts.add(new FixtureTopPostsDataSource.Subject(uri, null, List.of()));
      for (int count = 0; count < (index == 6 ? 2 : 5); count++)
        events.add(
            new FixtureTopPostsDataSource.Interaction(
                "event-" + index + "-" + count,
                uri,
                "did:plc:actor",
                index == 6 ? "repost" : "like",
                Instant.parse("2026-11-01T00:10:00.123456Z"),
                "create",
                List.of(),
                List.of()));
    }
    var source =
        new FixtureTopPostsDataSource(
            new FixtureTopPostsDataSource.Dataset(
                "test",
                Instant.parse("2026-10-26T00:00:00Z"),
                Instant.parse("2026-11-02T00:00:00Z"),
                new Catalogue(List.of(), List.of()),
                posts,
                events));
    var parameters = TopPostsQueryTest.parameters();
    parameters.set("top_n", "5");
    parameters.set("weight_like", "0");
    parameters.set("weight_repost", "3");
    var ranking = source.ranking(TopPostsQuery.ranking(parameters));
    assertThat(ranking.items()).hasSize(5);
    assertThat(ranking.items().getFirst().subject_uri()).endsWith("/p6");
    assertThat(source.detail(query(), "at://did:plc:test/app.bsky.feed.post/p6").item().reposts())
        .isEqualTo(2);
    assertThat(events.getFirst().event_time().toString()).endsWith("00:10:00.123456Z");
  }

  @Test
  void emptyAndUnsupportedNumericResultsHaveDistinctSemantics() {
    var source = new FixtureTopPostsDataSource(mapper);
    var parameters = TopPostsQueryTest.parameters();
    parameters.set("from", "2026-11-01T03:00:00Z");
    parameters.set("to", "2026-11-01T04:00:00Z");
    assertThat(source.ranking(TopPostsQuery.ranking(parameters)).items()).isEmpty();
    assertThatThrownBy(
            () -> new Weights(100, 1, 1, 1).contributions(new Counts(9007199254740991L, 0, 0, 0)))
        .hasMessageContaining("numeric range");
  }
}
