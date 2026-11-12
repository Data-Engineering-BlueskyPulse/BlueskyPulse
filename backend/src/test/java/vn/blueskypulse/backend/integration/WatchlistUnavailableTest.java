package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = "app.analytics.mode=live")
class WatchlistUnavailableTest extends ApiTestSupport {
  @Test
  void reportsUnavailableWithoutFakeZeroOrFixtureFallback() throws Exception {
    var browser = new Browser();
    browser.account();
    browser.create();
    var meta = browser.json(browser.call("GET", "/analytics/watchlists/meta", null, false));
    assertThat(meta.at("/data/available").asBoolean()).isFalse();
    assertThat(meta.at("/data/defaults").isNull()).isTrue();
    assertThat(meta.at("/meta/fixture_id").isNull()).isTrue();
    assertThat(browser.call("GET", "/analytics/watchlists/catalogue", null, false).statusCode())
        .isEqualTo(409);
  }
}
