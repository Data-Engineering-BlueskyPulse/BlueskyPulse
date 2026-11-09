package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = "app.analytics.mode=fixture")
class OverviewSourceContractTest extends ApiTestSupport {
  static final String VIEWING_WINDOW_QUERY =
      "from=2026-11-01T00:00:00Z&to=2026-11-02T00:00:00Z&timezone=UTC";
  static final List<String> OVERVIEW_DATA_ENDPOINTS =
      List.of(
          "/analytics/br1/series?kind=topic&labels=tech&bucket=hour&" + VIEWING_WINDOW_QUERY,
          "/analytics/posts/ranking?scope=topic&label=tech&top_n=5&weight_like=1&weight_repost=1&weight_reply=1&weight_quote=1&"
              + VIEWING_WINDOW_QUERY,
          "/analytics/languages/comparison?scope=topic&label=tech&langs=en&langs=unknown&"
              + VIEWING_WINDOW_QUERY,
          "/analytics/authors/ranking?topic_id=tech&metric=interaction_count&top_n=5&"
              + VIEWING_WINDOW_QUERY);

  @Test
  void composesWindowWithoutConflatingIndependentFixtureCounts() throws Exception {
    var browser = new Browser();
    browser.account();
    var workspace = browser.create();
    var panelResponses = new ArrayList<com.fasterxml.jackson.databind.JsonNode>();
    var fixtureIds = new HashSet<String>();
    for (String endpoint : OVERVIEW_DATA_ENDPOINTS) {
      var response = browser.call("GET", endpoint, null, false);
      assertThat(response.statusCode()).as(endpoint).isEqualTo(200);
      assertThat(response.headers().firstValue("Cache-Control")).hasValue("no-store");
      var body = browser.json(response);
      panelResponses.add(body);
      fixtureIds.add(body.at("/meta/fixture_id").asText());
      assertThat(body.at("/meta/workspace_id").asText()).isEqualTo(workspace.get("id").asText());
      assertThat(body.at("/meta/window/timezone").asText()).isEqualTo("UTC");
    }
    assertThat(fixtureIds)
        .containsExactlyInAnyOrder(
            "br1-demo-v1", "top-posts-demo-v1", "language-demo-v1", "authors-demo-v1");
    assertThat(panelResponses.get(0).at("/data/series/0/total").asInt()).isEqualTo(5);
    assertThat(panelResponses.get(1).at("/data/items/0/score").asInt()).isEqualTo(6);
    assertThat(panelResponses.get(1).at("/data/items/1/score").asInt()).isEqualTo(5);
    assertThat(panelResponses.get(1).at("/meta/window/bucket").asText()).isEqualTo("minute");
    var english = panelResponses.get(2).at("/data/rows/0");
    assertThat(english.get("new_post_count").asInt()).isEqualTo(3);
    assertThat(english.get("active_post_count").asInt()).isEqualTo(4);
    assertThat(english.get("interaction_count").asInt()).isEqualTo(4);
    assertThat(panelResponses.get(3).at("/data/items/0/author_did").asText())
        .isEqualTo("did:plc:a");
    assertThat(panelResponses.get(3).at("/data/items/1/author_did").asText())
        .isEqualTo("did:plc:d");
  }

  @Test
  void analyticsDoesNotDependOnWorkspaceDetailsOrEvidencePermission() throws Exception {
    var browser = new Browser();
    browser.account();
    var workspace = browser.create();
    var id = UUID.fromString(workspace.get("id").asText());
    jdbc.sql("UPDATE app.workspace_membership SET role='USER' WHERE workspace_id=:id")
        .param("id", id)
        .update();
    for (String permission : List.of("workspace.read", "evidence.read"))
      jdbc.sql(
              "INSERT INTO app.permission_override(membership_id,permission_code,effect) SELECT id,:permission,'DENY' FROM app.workspace_membership WHERE workspace_id=:id")
          .param("id", id)
          .param("permission", permission)
          .update();
    for (String endpoint : OVERVIEW_DATA_ENDPOINTS)
      assertThat(browser.call("GET", endpoint, null, false).statusCode()).isEqualTo(200);
    var posts = browser.json(browser.call("GET", OVERVIEW_DATA_ENDPOINTS.get(1), null, false));
    assertThat(posts.at("/data/items/0/preview_status").asText()).isEqualTo("restricted");
    assertThat(posts.at("/data/items/0/preview").isNull()).isTrue();
    jdbc.sql(
            "INSERT INTO app.permission_override(membership_id,permission_code,effect) SELECT id,'analytics.read','DENY' FROM app.workspace_membership WHERE workspace_id=:id")
        .param("id", id)
        .update();
    for (String endpoint : OVERVIEW_DATA_ENDPOINTS)
      assertThat(browser.call("GET", endpoint, null, false).statusCode()).isEqualTo(403);
  }
}
