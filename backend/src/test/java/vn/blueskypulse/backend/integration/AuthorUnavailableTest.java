package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = "app.analytics.mode=live")
class AuthorUnavailableTest extends ApiTestSupport {
  @Test
  void keepsLiveUnavailableAndAuthorizesBeforeValidationAndSource() throws Exception {
    var browser = new Browser();
    assertThat(browser.call("GET", "/analytics/authors/meta", null, false).statusCode())
        .isEqualTo(401);
    browser.account();
    var workspace = browser.create();
    var response = browser.call("GET", "/analytics/authors/meta", null, false);
    assertThat(response.statusCode()).isEqualTo(200);
    var body = browser.json(response);
    assertThat(body.at("/data/available").asBoolean()).isFalse();
    assertThat(body.at("/data/defaults").isNull()).isTrue();
    assertThat(body.at("/meta/coverage/status").asText()).isEqualTo("unknown");
    for (String endpoint :
        new String[] {
          "catalogue",
          "ranking" + AuthorApiTest.WINDOW,
          "series" + AuthorApiTest.WINDOW + "&author_did=did:plc:a"
        })
      assertThat(browser.call("GET", "/analytics/authors/" + endpoint, null, false).statusCode())
          .isEqualTo(409);
    var id = UUID.fromString(workspace.get("id").asText());
    jdbc.sql("UPDATE app.workspace_membership SET role='USER' WHERE workspace_id=:id")
        .param("id", id)
        .update();
    jdbc.sql(
            "INSERT INTO app.permission_override(membership_id,permission_code,effect) SELECT id,'analytics.read','DENY' FROM app.workspace_membership WHERE workspace_id=:id")
        .param("id", id)
        .update();
    for (String endpoint :
        new String[] {"meta", "catalogue", "ranking?invalid=yes", "series?author_did=bad"})
      assertThat(browser.call("GET", "/analytics/authors/" + endpoint, null, false).statusCode())
          .isEqualTo(403);
  }
}
