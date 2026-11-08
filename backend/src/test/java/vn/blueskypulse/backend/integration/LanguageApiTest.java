package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = "app.analytics.mode=fixture")
class LanguageApiTest extends ApiTestSupport {
  static final String WINDOW = "?from=2026-11-01T00:00:00Z&to=2026-11-01T02:00:00Z";
  static final String LANGS = "&langs=en&langs=vi&langs=unknown&langs=fr";

  @Test
  void servesWholeWindowMetricsAndIdenticalHourlyGrids() throws Exception {
    var browser = new Browser();
    browser.account();
    browser.create();
    var response =
        browser.call("GET", "/analytics/languages/comparison" + WINDOW + LANGS, null, false);
    assertThat(response.statusCode()).isEqualTo(200);
    assertThat(response.headers().firstValue("Cache-Control")).hasValue("no-store");
    var body = browser.json(response);
    var en = body.at("/data/rows/0");
    assertThat(en.get("lang").asText()).isEqualTo("en");
    assertThat(en.get("new_post_count").asLong()).isEqualTo(2);
    assertThat(en.get("active_post_count").asLong()).isEqualTo(3);
    assertThat(en.get("active_authors").asLong()).isEqualTo(2);
    assertThat(en.get("interaction_count").asLong()).isEqualTo(3);
    assertThat(en.get("posts_with_response").asLong()).isEqualTo(2);
    assertThat(en.get("response_rate").asDouble()).isCloseTo(2.0 / 3, within(1e-12));
    assertThat(body.at("/data/rows/3/response_rate").isNull()).isTrue();
    assertThat(body.at("/data/unknown_share/value").asDouble()).isEqualTo(.2);
    assertThat(body.at("/meta/fixture_id").asText()).isEqualTo("language-demo-v1");
    assertThat(response.body()).doesNotContain("subject_uri", "actor_did", "preview");
    var onlyEn =
        browser.json(
            browser.call(
                "GET", "/analytics/languages/comparison" + WINDOW + "&langs=en", null, false));
    assertThat(onlyEn.at("/data/unknown_share/all_language_active_post_count").asLong())
        .isEqualTo(5);
    var series =
        browser
            .json(browser.call("GET", "/analytics/languages/series" + WINDOW + LANGS, null, false))
            .at("/data/series");
    assertThat(series.size()).isEqualTo(4);
    for (var language : series) {
      assertThat(language.get("buckets").size()).isEqualTo(2);
      assertThat(language.at("/buckets/0/from").asText()).isEqualTo("2026-11-01T00:00:00Z");
    }
    assertThat(series.at("/0/buckets/1/interaction_count").asLong()).isEqualTo(2);
    assertThat(series.at("/3/buckets/1/new_post_count").asLong()).isZero();
    var meta = browser.json(browser.call("GET", "/analytics/languages/meta", null, false));
    assertThat(meta.at("/data/defaults/langs/2").asText()).isEqualTo("unknown");
    assertThat(
            browser
                .json(browser.call("GET", "/analytics/meta", null, false))
                .at("/data/capabilities/languages")
                .asBoolean())
        .isTrue();
    assertThat(
            browser
                .json(browser.call("GET", "/analytics/languages/catalogue", null, false))
                .at("/data/languages")
                .size())
        .isEqualTo(4);
  }

  @Test
  void preservesHashtagScopeAndValidatesInputs() throws Exception {
    var browser = new Browser();
    browser.account();
    browser.create();
    var tags =
        browser.json(
            browser.call(
                "GET", "/analytics/languages/top-hashtags" + WINDOW + "&lang=en", null, false));
    assertThat(tags.at("/data/top_hashtags/0/hashtag").asText()).isEqualTo("ai");
    assertThat(tags.at("/data/top_hashtags/0/active_post_count").asLong()).isEqualTo(2);
    var topic =
        browser.call(
            "GET",
            "/analytics/languages/top-hashtags" + WINDOW + "&lang=en&scope=topic&label=tech",
            null,
            false);
    assertThat(topic.statusCode()).isEqualTo(200);
    assertThat(browser.json(topic).at("/data/top_hashtags").isNull()).isTrue();
    assertThat(browser.json(topic).at("/data/top_hashtags_status").asText())
        .isEqualTo("unsupported_for_topic");
    for (String suffix :
        new String[] {
          "&bucket=hour",
          "&langs=en",
          "&scope=all&label=tech",
          "&timezone=UTC&timezone=UTC",
          "&workspace_id=x"
        })
      assertThat(
              browser
                  .call(
                      "GET",
                      "/analytics/languages/comparison" + WINDOW + "&langs=en" + suffix,
                      null,
                      false)
                  .statusCode())
          .isEqualTo(400);
    assertThat(
            browser
                .call("GET", "/analytics/languages/comparison" + WINDOW + "&langs=xx", null, false)
                .statusCode())
        .isEqualTo(404);
    assertThat(
            browser
                .call(
                    "GET",
                    "/analytics/languages/comparison"
                        + WINDOW
                        + "&langs=en&scope=topic&label=missing",
                    null,
                    false)
                .statusCode())
        .isEqualTo(404);
  }

  @Test
  void requiresAnalyticsButDoesNotRequireEvidencePermission() throws Exception {
    var browser = new Browser();
    assertThat(browser.call("GET", "/analytics/languages/meta", null, false).statusCode())
        .isEqualTo(401);
    browser.account();
    var workspace = browser.create();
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
                .call("GET", "/analytics/languages/comparison" + WINDOW + LANGS, null, false)
                .statusCode())
        .isEqualTo(200);
    jdbc.sql(
            "INSERT INTO app.permission_override(membership_id,permission_code,effect) SELECT id,'analytics.read','DENY' FROM app.workspace_membership WHERE workspace_id=:id")
        .param("id", id)
        .update();
    for (String path :
        new String[] {
          "meta",
          "catalogue",
          "comparison" + WINDOW + LANGS,
          "series" + WINDOW + LANGS,
          "top-hashtags" + WINDOW + "&lang=en"
        })
      assertThat(browser.call("GET", "/analytics/languages/" + path, null, false).statusCode())
          .isEqualTo(403);
  }
}
