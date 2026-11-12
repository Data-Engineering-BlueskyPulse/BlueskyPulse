package vn.blueskypulse.backend.modules.activityhours.service;

import static org.assertj.core.api.Assertions.*;

import org.junit.jupiter.api.Test;
import org.springframework.util.LinkedMultiValueMap;
import vn.blueskypulse.backend.common.exception.ApiException;

class ActivityHourQueryTest {
  static LinkedMultiValueMap<String, String> parameters() {
    var p = new LinkedMultiValueMap<String, String>();
    p.set("kind", "all");
    p.set("from", "2026-10-05T00:00:00Z");
    p.set("to", "2026-11-02T00:00:00Z");
    p.set("timezone", "UTC");
    return p;
  }

  @Test
  void acceptsBoundsWithoutChangingExistingAnalyticsLimits() {
    var p = parameters();
    assertThat(ActivityHourQuery.heatmap(p).topN()).isEqualTo(10);
    for (String end : new String[] {"2026-10-12T00:00:00Z", "2026-11-30T00:00:00Z"}) {
      p.set("to", end);
      assertThat(ActivityHourQuery.heatmap(p).window().bucket()).isEqualTo("hour");
    }
    p.set("bucket", "hour");
    assertThatThrownBy(() -> vn.blueskypulse.backend.modules.analytics.dto.AnalyticsWindow.parse(p))
        .isInstanceOf(ApiException.class);
  }

  @Test
  void rejectsMalformedWindowsScopeZonesAndRepeatedFields() {
    String[][] invalid = {
      {"kind", "watchlist"},
      {"value", "tech"},
      {"timezone", "Asia/Kolkata"},
      {"from", "2026-10-05T00:30:00Z"},
      {"to", "2026-10-11T23:00:00Z"},
      {"to", "2026-11-30T01:00:00Z"},
      {"from", "2026-10-05T00:00:00.000001Z"},
      {"metric", "likes"},
      {"top_n", "20"},
      {"workspace_id", "x"}
    };
    for (var pair : invalid) {
      var p = parameters();
      p.set(pair[0], pair[1]);
      assertThatThrownBy(() -> ActivityHourQuery.heatmap(p))
          .as(pair[0] + pair[1])
          .isInstanceOf(ApiException.class);
    }
    var p = parameters();
    p.add("kind", "all");
    var repeated = p;
    assertThatThrownBy(() -> ActivityHourQuery.heatmap(repeated)).isInstanceOf(ApiException.class);
    p = parameters();
    p.set("kind", "topic");
    var missing = p;
    assertThatThrownBy(() -> ActivityHourQuery.heatmap(missing)).isInstanceOf(ApiException.class);
  }

  @Test
  void detailUsesOnlyBaseScopeAndCellParameters() {
    var p = parameters();
    p.set("weekday", "1");
    p.set("hour", "20");
    assertThat(ActivityHourQuery.occurrences(p).hour()).isEqualTo(20);
    for (String extra : new String[] {"metric", "top_n"}) {
      var bad = new LinkedMultiValueMap<>(p);
      bad.set(extra, "5");
      assertThatThrownBy(() -> ActivityHourQuery.occurrences(bad)).isInstanceOf(ApiException.class);
    }
    p.set("hour", "24");
    assertThatThrownBy(() -> ActivityHourQuery.occurrences(p)).isInstanceOf(ApiException.class);
  }
}
