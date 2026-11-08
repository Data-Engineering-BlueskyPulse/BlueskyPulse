package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = "app.analytics.mode=fixture")
class AuthorApiTest extends ApiTestSupport {
  static final String WINDOW = "?topic_id=tech&from=2026-11-01T00:00:00Z&to=2026-11-01T02:00:00Z";

  @Test
  void servesRecipientRankingsAndAppliedActivityWithoutEvidencePermission() throws Exception {
    var browser = new Browser();
    browser.account();
    var workspace = browser.create();
    var response = browser.call("GET", "/analytics/authors/ranking" + WINDOW, null, false);
    assertThat(response.statusCode()).isEqualTo(200);
    assertThat(response.headers().firstValue("Cache-Control")).hasValue("no-store");
    var body = browser.json(response);
    assertThat(body.at("/data/items/0/author_did").asText()).isEqualTo("did:plc:d");
    assertThat(body.at("/data/items/0/new_post_count").asLong()).isZero();
    assertThat(body.at("/data/items/0/interaction_count").asLong()).isEqualTo(4);
    assertThat(body.at("/data/items/0/distinct_engagers").asLong()).isEqualTo(1);
    assertThat(body.at("/data/items").size()).isEqualTo(3);
    assertThat(body.at("/meta/fixture_id").asText()).isEqualTo("authors-demo-v1");
    assertThat(response.body()).doesNotContain("post_uri", "actor_did", "profile", "avg_");
    var series =
        browser.json(
            browser.call(
                "GET",
                "/analytics/authors/series" + WINDOW + "&author_did=did:plc:a",
                null,
                false));
    assertThat(series.at("/data/totals/new_post_count").asLong()).isEqualTo(2);
    assertThat(series.at("/data/totals/interaction_count").asLong()).isEqualTo(3);
    assertThat(series.at("/data/totals/distinct_engagers").asLong()).isEqualTo(2);
    assertThat(series.at("/data/buckets").size()).isEqualTo(2);
    assertThat(
            browser
                .json(browser.call("GET", "/analytics/authors/meta", null, false))
                .at("/data/defaults/topic_id")
                .asText())
        .isEqualTo("tech");
    assertThat(
            browser
                .json(browser.call("GET", "/analytics/authors/catalogue", null, false))
                .at("/data/topics")
                .size())
        .isEqualTo(3);
    assertThat(
            browser
                .json(browser.call("GET", "/analytics/meta", null, false))
                .at("/data/capabilities/authors")
                .asBoolean())
        .isTrue();
    UUID id = UUID.fromString(workspace.get("id").asText());
    jdbc.sql("UPDATE app.workspace_membership SET role='USER' WHERE workspace_id=:id")
        .param("id", id)
        .update();
    jdbc.sql(
            "INSERT INTO app.permission_override(membership_id,permission_code,effect) SELECT id,'evidence.read','DENY' FROM app.workspace_membership WHERE workspace_id=:id")
        .param("id", id)
        .update();
    assertThat(
            browser
                .call(
                    "GET",
                    "/analytics/authors/series" + WINDOW + "&author_did=did:plc:a",
                    null,
                    false)
                .statusCode())
        .isEqualTo(200);
    jdbc.sql(
            "INSERT INTO app.permission_override(membership_id,permission_code,effect) SELECT id,'analytics.read','DENY' FROM app.workspace_membership WHERE workspace_id=:id")
        .param("id", id)
        .update();
    for (String endpoint :
        new String[] {
          "meta?invalid=x", "catalogue", "ranking" + WINDOW, "series" + WINDOW + "&author_did=bad"
        })
      assertThat(browser.call("GET", "/analytics/authors/" + endpoint, null, false).statusCode())
          .isEqualTo(403);
  }

  @Test
  void validatesScopeAndReturnsNoInventedCandidates() throws Exception {
    var browser = new Browser();
    assertThat(browser.call("GET", "/analytics/authors/meta", null, false).statusCode())
        .isEqualTo(401);
    browser.account();
    browser.create();
    for (String suffix :
        new String[] {
          "&metric=average",
          "&bucket=hour",
          "&scope=all",
          "&workspace_id=fake",
          "&source_key=x",
          "&topic_id=news",
          "&top_n=6"
        })
      assertThat(
              browser
                  .call("GET", "/analytics/authors/ranking" + WINDOW + suffix, null, false)
                  .statusCode())
          .isEqualTo(400);
    assertThat(
            browser
                .call(
                    "GET",
                    "/analytics/authors/series" + WINDOW + "&author_did=did:plc:g",
                    null,
                    false)
                .statusCode())
        .isEqualTo(404);
    assertThat(
            browser
                .call(
                    "GET",
                    "/analytics/authors/ranking" + WINDOW.replace("tech", "missing"),
                    null,
                    false)
                .statusCode())
        .isEqualTo(404);
    var empty =
        browser.json(
            browser.call(
                "GET",
                "/analytics/authors/ranking" + WINDOW.replace("tech", "quiet"),
                null,
                false));
    assertThat(empty.at("/data/items").size()).isZero();
    var posts =
        browser.json(
            browser.call(
                "GET",
                "/analytics/authors/ranking" + WINDOW + "&metric=new_post_count",
                null,
                false));
    assertThat(posts.at("/data/items/0/author_did").asText()).isEqualTo("did:plc:a");
    assertThat(posts.at("/data/items/2/author_did").asText()).isEqualTo("did:plc:d");
  }

  @Test
  void identifiesTheOutOfRangeFieldForFormFeedback() throws Exception {
    var browser = new Browser();
    browser.account();
    browser.create();
    for (var bounds :
        java.util.List.of(
            java.util.List.of("from", "2026-10-25T23:00:00Z", "2026-10-26T01:00:00Z"),
            java.util.List.of("to", "2026-11-01T23:00:00Z", "2026-11-02T01:00:00Z"))) {
      var response =
          browser.call(
              "GET",
              "/analytics/authors/ranking?topic_id=tech&from="
                  + bounds.get(1)
                  + "&to="
                  + bounds.get(2),
              null,
              false);
      assertThat(response.statusCode()).isEqualTo(400);
      assertThat(browser.json(response).at("/code").asText())
          .isEqualTo("FIXTURE_WINDOW_OUT_OF_RANGE");
      assertThat(browser.json(response).at("/field_errors/" + bounds.getFirst()).asText())
          .isNotBlank();
    }
  }
}
