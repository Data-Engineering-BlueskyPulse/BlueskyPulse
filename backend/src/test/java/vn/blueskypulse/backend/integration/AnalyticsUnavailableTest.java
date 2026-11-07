package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = "app.analytics.mode=live")
class AnalyticsUnavailableTest extends ApiTestSupport {
  @Test
  void ac01_liveDoesNotFallbackToFixture() throws Exception {
    var b = new Browser();
    b.account();
    b.create();
    var meta = b.json(b.call("GET", "/analytics/meta", null, false));
    assertThat(meta.at("/data/available").asBoolean()).isFalse();
    assertThat(meta.at("/meta/fixture_id").isNull()).isTrue();
    var response = b.call("GET", "/analytics/br1/labels?kind=topic", null, false);
    assertThat(response.statusCode()).isEqualTo(409);
    assertThat(b.json(response).get("code").asText()).isEqualTo("SOURCE_NOT_CONNECTED");
  }
}
