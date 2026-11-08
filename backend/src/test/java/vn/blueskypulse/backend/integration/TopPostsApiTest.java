package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = "app.analytics.mode=fixture")
class TopPostsApiTest extends ApiTestSupport {
  static final String WINDOW = "?from=2026-11-01T00:00:00Z&to=2026-11-01T02:00:00Z";

  @Test
  void servesTypedRankingAndRedactsEveryPreviewAfterPermissionChanges() throws Exception {
    var browser = new Browser();
    browser.account();
    var workspace = browser.create();
    var response = browser.call("GET", "/analytics/posts/ranking" + WINDOW, null, false);
    assertThat(response.statusCode()).isEqualTo(200);
    assertThat(response.headers().firstValue("Cache-Control")).hasValue("no-store");
    var body = browser.json(response);
    assertThat(body.at("/data/items/0/score").asLong()).isEqualTo(6);
    assertThat(body.at("/data/items/0/preview/text").asText()).isEqualTo("Public discussion p1");
    assertThat(body.at("/meta/workspace_id").asText()).isEqualTo(workspace.get("id").asText());
    assertThat(
            browser
                .json(browser.call("GET", "/analytics/meta", null, false))
                .at("/data/capabilities/top_posts")
                .asBoolean())
        .isTrue();
    String post = "&subject_uri=at%3A%2F%2Fdid%3Aplc%3Aauthor%2Fapp.bsky.feed.post%2Fp1";
    var detail =
        browser.json(browser.call("GET", "/analytics/posts/detail" + WINDOW + post, null, false));
    assertThat(detail.at("/data/contributions/like").asLong()).isEqualTo(3);
    jdbc.sql("UPDATE app.workspace_membership SET role='USER' WHERE workspace_id=:id")
        .param("id", java.util.UUID.fromString(workspace.get("id").asText()))
        .update();
    jdbc.sql(
            "INSERT INTO app.permission_override(membership_id,permission_code,effect) SELECT id,'evidence.read','DENY' FROM app.workspace_membership WHERE workspace_id=:id")
        .param("id", java.util.UUID.fromString(workspace.get("id").asText()))
        .update();
    var restricted = browser.call("GET", "/analytics/posts/ranking" + WINDOW, null, false);
    assertThat(restricted.statusCode()).isEqualTo(200);
    assertThat(restricted.body())
        .doesNotContain("Public discussion", "Demo author", "post_created_at");
    assertThat(browser.json(restricted).at("/data/items/0/preview_status").asText())
        .isEqualTo("restricted");
    assertThat(
            browser
                .call("GET", "/analytics/posts/detail" + WINDOW + post, null, false)
                .statusCode())
        .isEqualTo(403);
    jdbc.sql(
            "INSERT INTO app.permission_override(membership_id,permission_code,effect) SELECT id,'analytics.read','DENY' FROM app.workspace_membership WHERE workspace_id=:id")
        .param("id", java.util.UUID.fromString(workspace.get("id").asText()))
        .update();
    for (String path :
        new String[] {"meta", "catalogue", "ranking" + WINDOW, "detail" + WINDOW + post})
      assertThat(browser.call("GET", "/analytics/posts/" + path, null, false).statusCode())
          .isEqualTo(403);
  }

  @Test
  void rejectsTenantUnsupportedInputsAndUnknownLabelsWithoutChangingDefaults() throws Exception {
    var browser = new Browser();
    browser.account();
    browser.create();
    var meta = browser.json(browser.call("GET", "/analytics/posts/meta", null, false));
    assertThat(meta.at("/data/defaults/to").asText()).isEqualTo("2026-11-02T00:00:00Z");
    assertThat(
            browser
                .call(
                    "GET", "/analytics/posts/ranking" + WINDOW + "&workspace_id=fake", null, false)
                .statusCode())
        .isEqualTo(400);
    assertThat(
            browser
                .call(
                    "GET",
                    "/analytics/posts/ranking" + WINDOW + "&scope=topic&label=missing",
                    null,
                    false)
                .statusCode())
        .isEqualTo(404);
    assertThat(
            browser
                .call("GET", "/analytics/posts/ranking" + WINDOW + "&weight_like=1.5", null, false)
                .statusCode())
        .isEqualTo(400);
    assertThat(
            browser
                .call(
                    "GET",
                    "/analytics/posts/ranking" + WINDOW + "&scope=all&label=tech",
                    null,
                    false)
                .statusCode())
        .isEqualTo(400);
  }
}
