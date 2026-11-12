package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = "app.analytics.mode=live")
class TopPostsUnavailableTest extends ApiTestSupport {
  @Test
  void authenticatesBeforeAvailabilityAndNeverFallsBackToFixture() throws Exception {
    var browser = new Browser();
    assertThat(browser.call("GET", "/analytics/posts/meta", null, false).statusCode())
        .isEqualTo(401);
    browser.account();
    browser.create();
    var meta = browser.json(browser.call("GET", "/analytics/posts/meta", null, false));
    assertThat(meta.at("/data/available").asBoolean()).isFalse();
    assertThat(meta.at("/meta/coverage/status").asText()).isEqualTo("unknown");
    assertThat(meta.at("/data/defaults").isNull()).isTrue();
    assertThat(
            browser
                .call("GET", "/analytics/posts/ranking" + TopPostsApiTest.WINDOW, null, false)
                .statusCode())
        .isEqualTo(409);
  }
}
