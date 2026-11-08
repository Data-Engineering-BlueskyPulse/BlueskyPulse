package vn.blueskypulse.backend.modules.activityhours.service;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.json.JsonMapper;
import org.junit.jupiter.api.Test;
import vn.blueskypulse.backend.modules.activityhours.domain.ActivityHourCalculator;

class ActivityHourFixtureTest {
  final FixtureActivityHourDataSource source =
      new FixtureActivityHourDataSource(JsonMapper.builder().findAndAddModules().build());

  ActivityHourQuery query(String kind, String value) {
    var p = ActivityHourQueryTest.parameters();
    p.set("kind", kind);
    if (value != null) p.set("value", value);
    return ActivityHourQuery.heatmap(p);
  }

  @Test
  void excludesPendingFromBothSumsAndDenominatorAndPreservesNullVsZero() {
    var q = query("topic", "tech");
    var calculator = new ActivityHourCalculator();
    var result = calculator.heatmap(source.load(q), q);
    assertThat(result.coverage().covered_hours()).isEqualTo(667);
    assertThat(result.coverage().partial_hours()).isEqualTo(1);
    assertThat(result.coverage().unknown_hours()).isEqualTo(4);
    var cell = result.cells().get(20);
    assertThat(cell.covered_occurrences()).isEqualTo(3);
    assertThat(cell.totals().new_post_count()).isEqualTo(20);
    assertThat(cell.totals().interaction_count()).isEqualTo(60);
    assertThat(cell.avg_posts_per_occurrence()).isEqualByComparingTo("6.666667");
    assertThat(result.cells().get(21).totals().new_post_count()).isNull();
    assertThat(result.cells().getFirst().totals().new_post_count()).isZero();
    assertThat(result.top().getFirst()).isEqualTo(cell);
    var detail = calculator.occurrences(source.load(q), q, 1, 20);
    assertThat(detail.items()).hasSize(4);
    assertThat(detail.items().getLast().new_post_count()).isNull();
    assertThat(calculator.gaps(source.load(q))).hasSize(5);
  }

  @Test
  void distinguishesInsufficientKnownCoverageFromUnknownAndTracking() {
    var calculator = new ActivityHourCalculator();
    var p = ActivityHourQueryTest.parameters();
    p.set("kind", "topic");
    p.set("value", "tech");
    p.set("to", "2026-10-12T00:00:00Z");
    var shortQuery = ActivityHourQuery.heatmap(p);
    var shortResult = calculator.heatmap(source.load(shortQuery), shortQuery);
    assertThat(shortResult.coverage().covered_hours()).isEqualTo(167);
    assertThat(shortResult.reason()).isEqualTo("INSUFFICIENT_COVERAGE");
    assertThat(shortResult.top()).isEmpty();
    assertThat(shortResult.cells()).allMatch(c -> c.avg_posts_per_occurrence() == null);
    for (String value : new String[] {"quiet", "unobserved"}) {
      var q = query("topic", value);
      var r = calculator.heatmap(source.load(q), q);
      assertThat(r.ranking_available()).isEqualTo(value.equals("quiet"));
    }
    var ai = query("hashtag", "ai");
    var r = calculator.heatmap(source.load(ai), ai);
    assertThat(r.coverage().covered_hours()).isEqualTo(336);
    assertThat(r.cells().get(20).avg_interactions_per_occurrence()).isEqualByComparingTo("30");
    assertThat(calculator.gaps(source.load(ai))).hasSize(1);
  }

  @Test
  void usesFullSourceScopeAndMovesLocalHoursWithoutChangingCounts() {
    var calculator = new ActivityHourCalculator();
    for (String kind : new String[] {"all", "language"}) {
      var q = query(kind, kind.equals("all") ? null : "en");
      assertThat(calculator.heatmap(source.load(q), q).cells().get(20).totals().new_post_count())
          .isEqualTo(520);
    }
    var p = ActivityHourQueryTest.parameters();
    p.set("kind", "topic");
    p.set("value", "tech");
    p.set("timezone", "Asia/Ho_Chi_Minh");
    var q = ActivityHourQuery.heatmap(p);
    assertThat(calculator.heatmap(source.load(q), q).cells().get(27).totals().interaction_count())
        .isEqualTo(60);
  }

  @Test
  void rejectsUnknownCatalogueAndFixtureWindows() {
    var p = ActivityHourQueryTest.parameters();
    p.set("kind", "topic");
    p.set("value", "missing");
    assertThatThrownBy(() -> source.load(ActivityHourQuery.heatmap(p)))
        .hasMessageContaining("catalogue");
    p.set("kind", "all");
    p.remove("value");
    p.set("from", "2026-09-28T00:00:00Z");
    assertThatThrownBy(() -> source.load(ActivityHourQuery.heatmap(p)))
        .hasMessageContaining("fixture");
  }

  @Test
  void rejectsFractionalCountsAtJsonBoundaryInsteadOfTruncating() throws Exception {
    var mapper = JsonMapper.builder().findAndAddModules().build();
    try (var input =
        new org.springframework.core.io.ClassPathResource("fixtures/activity-hours-demo-v1.json")
            .getInputStream()) {
      var tree = mapper.readTree(input);
      ((com.fasterxml.jackson.databind.node.ObjectNode) tree.at("/rows/0")).put("posts", 8.5);
      var bytes = mapper.writeValueAsBytes(tree);
      assertThatThrownBy(
              () ->
                  FixtureActivityHourDataSource.parse(
                      mapper, new java.io.ByteArrayInputStream(bytes)))
          .isInstanceOf(java.io.IOException.class);
    }
  }

  @Test
  void rejectsMissingAndNullJsonCountsInsteadOfFabricatingZero() throws Exception {
    var mapper = JsonMapper.builder().findAndAddModules().build();
    for (String field : new String[] {"posts", "interactions"})
      for (boolean missing : new boolean[] {true, false}) {
        try (var input =
            new org.springframework.core.io.ClassPathResource(
                    "fixtures/activity-hours-demo-v1.json")
                .getInputStream()) {
          var tree = mapper.readTree(input);
          var row = (com.fasterxml.jackson.databind.node.ObjectNode) tree.at("/rows/0");
          if (missing) row.remove(field);
          else row.putNull(field);
          var bytes = mapper.writeValueAsBytes(tree);
          assertThatThrownBy(
                  () ->
                      FixtureActivityHourDataSource.parse(
                          mapper, new java.io.ByteArrayInputStream(bytes)))
              .isInstanceOf(java.io.IOException.class);
        }
      }
  }
}
