package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = "app.analytics.mode=live")
class ActivityHourUnavailableTest extends ApiTestSupport {
  @Test
  void doesNotFabricateLiveCoverageOrFallbackCounts() throws Exception {
    var b = new Browser();
    b.account();
    b.create();
    var body = b.json(b.call("GET", ActivityHourApiTest.BASE + "meta", null, false));
    assertThat(body.at("/data/available").asBoolean()).isFalse();
    assertThat(body.at("/data/defaults").isNull()).isTrue();
    assertThat(body.at("/meta/coverage/status").asText()).isEqualTo("unknown");
    for (String endpoint :
        new String[] {
          "catalogue",
          "heatmap" + ActivityHourApiTest.WINDOW,
          "occurrences" + ActivityHourApiTest.WINDOW + "&weekday=1&hour=20"
        })
      assertThat(b.call("GET", ActivityHourApiTest.BASE + endpoint, null, false).statusCode())
          .isEqualTo(409);
  }
}
