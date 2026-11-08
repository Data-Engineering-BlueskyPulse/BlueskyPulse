package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = "app.analytics.mode=fixture")
class ActivityHourApiTest extends ApiTestSupport {
  static final String BASE = "/analytics/activity-hours/";
  static final String WINDOW =
      "?kind=topic&value=tech&from=2026-10-05T00:00:00Z&to=2026-11-02T00:00:00Z&timezone=UTC";

  @Test
  void exposesCoverageOracleGapsAndStrictParameters() throws Exception {
    var b = new Browser();
    b.account();
    b.create();
    var response = b.call("GET", BASE + "heatmap" + WINDOW, null, false);
    assertThat(response.statusCode()).isEqualTo(200);
    assertThat(response.headers().firstValue("Cache-Control")).hasValue("no-store");
    var body = b.json(response);
    assertThat(body.at("/data/coverage/covered_hours").asInt()).isEqualTo(667);
    assertThat(body.at("/data/cells").size()).isEqualTo(168);
    assertThat(body.at("/data/top/0/totals/interaction_count").asInt()).isEqualTo(60);
    assertThat(body.at("/meta/coverage/gaps").size()).isEqualTo(5);
    assertThat(
            b.json(b.call("GET", BASE + "meta", null, false)).at("/meta/coverage/status").asText())
        .isEqualTo("unknown");
    assertThat(
            b.json(b.call("GET", BASE + "occurrences" + WINDOW + "&weekday=1&hour=20", null, false))
                .at("/data/items/3/new_post_count")
                .isNull())
        .isTrue();
    assertThat(
            b.json(b.call("GET", "/analytics/meta", null, false))
                .at("/data/capabilities/activity_hours")
                .asBoolean())
        .isTrue();
    for (String endpoint :
        new String[] {
          "meta?x=1",
          "catalogue?kind=all",
          "heatmap" + WINDOW + "&metric=likes",
          "heatmap" + WINDOW + "&kind=all",
          "occurrences" + WINDOW + "&weekday=1&hour=20&top_n=5"
        })
      assertThat(b.call("GET", BASE + endpoint, null, false).statusCode())
          .as(endpoint)
          .isEqualTo(400);
    var out =
        b.json(
            b.call(
                "GET", BASE + "heatmap" + WINDOW.replace("2026-10-05", "2026-09-28"), null, false));
    assertThat(out.at("/code").asText()).isEqualTo("FIXTURE_WINDOW_OUT_OF_RANGE");
    assertThat(out.at("/field_errors/from").asText()).isNotBlank();
  }

  @Test
  void linksOnlyOutOfBoundsEndpointToTheInvalidField() throws Exception {
    var b = new Browser();
    b.account();
    b.create();
    var body =
        b.json(
            b.call(
                "GET", BASE + "heatmap" + WINDOW.replace("2026-11-02", "2026-11-03"), null, false));
    assertThat(body.at("/field_errors/from").isMissingNode()).isTrue();
    assertThat(body.at("/field_errors/to").asText()).isNotBlank();
  }

  @Test
  void authorizesEveryReadBeforeQueryAndDoesNotRequireEvidence() throws Exception {
    var b = new Browser();
    for (String endpoint : new String[] {"meta", "catalogue", "heatmap?bad=1", "occurrences?bad=1"})
      assertThat(b.call("GET", BASE + endpoint, null, false).statusCode()).isEqualTo(401);
    b.account();
    assertThat(b.call("GET", BASE + "meta", null, false).statusCode()).isEqualTo(404);
    var workspace = b.create();
    var id = UUID.fromString(workspace.get("id").asText());
    jdbc.sql("UPDATE app.workspace_membership SET role='USER' WHERE workspace_id=:id")
        .param("id", id)
        .update();
    jdbc.sql(
            "INSERT INTO app.permission_override(membership_id,permission_code,effect) SELECT id,'evidence.read','DENY' FROM app.workspace_membership WHERE workspace_id=:id")
        .param("id", id)
        .update();
    assertThat(b.call("GET", BASE + "heatmap" + WINDOW, null, false).statusCode()).isEqualTo(200);
    jdbc.sql(
            "INSERT INTO app.permission_override(membership_id,permission_code,effect) SELECT id,'analytics.read','DENY' FROM app.workspace_membership WHERE workspace_id=:id")
        .param("id", id)
        .update();
    for (String endpoint :
        new String[] {"meta?bad=1", "catalogue", "heatmap?bad=1", "occurrences?bad=1"})
      assertThat(b.call("GET", BASE + endpoint, null, false).statusCode()).isEqualTo(403);
  }
}
