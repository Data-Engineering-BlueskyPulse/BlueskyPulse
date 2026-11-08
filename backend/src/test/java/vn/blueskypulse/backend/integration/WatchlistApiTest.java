package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = "app.analytics.mode=fixture")
class WatchlistApiTest extends ApiTestSupport {
  static final String WINDOW =
      "?from=2026-11-01T00:00:00Z&to=2026-11-01T02:00:00Z&bucket=hour&timezone=UTC";

  @Test
  void servesOracleAndChecksStoredReadPermissionsOnEveryRequest() throws Exception {
    var browser = new Browser();
    browser.account();
    var workspace = browser.create();
    var response = browser.call("GET", "/analytics/watchlists/ai/series" + WINDOW, null, false);
    assertThat(response.statusCode()).isEqualTo(200);
    var body = browser.json(response);
    assertThat(
            browser
                .json(browser.call("GET", "/analytics/meta", null, false))
                .at("/data/capabilities/watchlists")
                .asBoolean())
        .isTrue();
    assertThat(body.at("/data/total").asLong()).isEqualTo(2);
    assertThat(body.at("/meta/unit").asText()).isEqualTo("post_mention");
    assertThat(body.at("/meta/workspace_id").asText()).isEqualTo(workspace.get("id").asText());
    var evidence =
        browser.json(
            browser.call("GET", "/analytics/watchlists/ai/evidence" + WINDOW, null, false));
    assertThat(evidence.at("/data/total").asLong()).isEqualTo(2);
    jdbc.sql("UPDATE app.workspace_membership SET role='USER' WHERE workspace_id=:id")
        .param("id", java.util.UUID.fromString(workspace.get("id").asText()))
        .update();
    assertThat(
            browser
                .call("GET", "/analytics/watchlists/ai/series" + WINDOW, null, false)
                .statusCode())
        .isEqualTo(200);
    jdbc.sql(
            "INSERT INTO app.permission_override(membership_id,permission_code,effect) SELECT id,'watchlists.read','DENY' FROM app.workspace_membership WHERE workspace_id=:id")
        .param("id", java.util.UUID.fromString(workspace.get("id").asText()))
        .update();
    assertThat(
            browser
                .call("GET", "/analytics/watchlists/ai/series" + WINDOW, null, false)
                .statusCode())
        .isEqualTo(403);
  }

  @Test
  void rejectsInvalidQueriesAndEvidenceWithoutReadPermission() throws Exception {
    var browser = new Browser();
    browser.account();
    var workspace = browser.create();
    assertThat(
            browser
                .call("GET", "/analytics/watchlists/missing/series" + WINDOW, null, false)
                .statusCode())
        .isEqualTo(404);
    assertThat(
            browser
                .call("GET", "/analytics/watchlists/ai/series" + WINDOW + "&lang=en", null, false)
                .statusCode())
        .isEqualTo(400);
    assertThat(
            browser
                .call(
                    "GET",
                    "/analytics/watchlists/ai/series" + WINDOW + "&bucket=minute",
                    null,
                    false)
                .statusCode())
        .isEqualTo(400);
    jdbc.sql("UPDATE app.workspace_membership SET role='USER' WHERE workspace_id=:id")
        .param("id", java.util.UUID.fromString(workspace.get("id").asText()))
        .update();
    jdbc.sql(
            "INSERT INTO app.permission_override(membership_id,permission_code,effect) SELECT id,'evidence.read','DENY' FROM app.workspace_membership WHERE workspace_id=:id")
        .param("id", java.util.UUID.fromString(workspace.get("id").asText()))
        .update();
    assertThat(
            browser
                .call("GET", "/analytics/watchlists/ai/evidence" + WINDOW, null, false)
                .statusCode())
        .isEqualTo(403);
    assertThat(
            browser
                .call("GET", "/analytics/watchlists/ai/series" + WINDOW, null, false)
                .statusCode())
        .isEqualTo(200);
  }
}
