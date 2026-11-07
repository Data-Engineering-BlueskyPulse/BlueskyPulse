package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = "app.analytics.mode=fixture")
class Br1ApiTest extends ApiTestSupport {
  private final String query =
      "?kind=topic&from=2026-11-01T00:00:00Z&to=2026-11-02T00:00:00Z&bucket=hour";

  @Test
  void ac02_fixtureMetaAndOracle() throws Exception {
    var b = new Browser();
    b.account();
    var workspace = b.create();
    var meta = b.call("GET", "/analytics/meta", null, false);
    assertThat(meta.statusCode()).isEqualTo(200);
    assertThat(b.json(meta).at("/meta/workspace_id").asText())
        .isEqualTo(workspace.get("id").asText());
    assertThat(b.json(meta).at("/meta/source_mode").asText()).isEqualTo("fixture");
    var series =
        b.call(
            "GET",
            "/analytics/br1/series" + query + "&labels=tech&labels=news&labels=quiet",
            null,
            false);
    assertThat(series.statusCode()).isEqualTo(200);
    var data = b.json(series).at("/data/series");
    assertThat(data.get(0).get("total").asInt()).isEqualTo(5);
    assertThat(data.get(1).get("total").asInt()).isEqualTo(3);
    assertThat(data.get(2).get("total").asInt()).isZero();
  }

  @Test
  void ac08_permissionsAreFreshAndEvidenceRequiresItsOwnAction() throws Exception {
    var b = new Browser();
    b.account();
    b.create();
    var user = b.json(b.call("GET", "/auth/me", null, false)).at("/user/id").asText();
    jdbc.sql("UPDATE app.workspace_membership SET role='USER' WHERE user_id=:id")
        .param("id", java.util.UUID.fromString(user))
        .update();
    jdbc.sql(
            "INSERT INTO app.permission_override(membership_id,permission_code,effect) SELECT id,'evidence.read','DENY' FROM app.workspace_membership WHERE user_id=:id")
        .param("id", java.util.UUID.fromString(user))
        .update();
    assertThat(
            b.call("GET", "/analytics/br1/series" + query + "&labels=tech", null, false)
                .statusCode())
        .isEqualTo(200);
    assertThat(
            b.call("GET", "/analytics/br1/evidence" + query + "&label=tech", null, false)
                .statusCode())
        .isEqualTo(403);
    jdbc.sql(
            "INSERT INTO app.permission_override(membership_id,permission_code,effect) SELECT id,'analytics.read','DENY' FROM app.workspace_membership WHERE user_id=:id")
        .param("id", java.util.UUID.fromString(user))
        .update();
    assertThat(b.call("GET", "/analytics/meta", null, false).statusCode()).isEqualTo(403);
  }
}
