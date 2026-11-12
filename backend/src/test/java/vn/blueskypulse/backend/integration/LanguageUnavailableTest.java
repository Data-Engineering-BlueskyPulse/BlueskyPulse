package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = "app.analytics.mode=live")
class LanguageUnavailableTest extends ApiTestSupport {
  @Test
  void authenticatesBeforeAvailabilityAndNeverInventsFixtureData() throws Exception {
    var browser = new Browser();
    assertThat(browser.call("GET", "/analytics/languages/meta", null, false).statusCode())
        .isEqualTo(401);
    browser.account();
    browser.create();
    var response = browser.call("GET", "/analytics/languages/meta", null, false);
    assertThat(response.statusCode()).isEqualTo(200);
    var meta = browser.json(response);
    assertThat(meta.at("/data/available").asBoolean()).isFalse();
    assertThat(meta.at("/data/defaults").isNull()).isTrue();
    assertThat(meta.at("/meta/coverage/status").asText()).isEqualTo("unknown");
    for (String path :
        new String[] {
          "catalogue",
          "comparison" + LanguageApiTest.WINDOW + "&langs=en",
          "series" + LanguageApiTest.WINDOW + "&langs=en",
          "top-hashtags" + LanguageApiTest.WINDOW + "&lang=en&scope=topic&label=tech"
        })
      assertThat(browser.call("GET", "/analytics/languages/" + path, null, false).statusCode())
          .isEqualTo(409);
  }
}
