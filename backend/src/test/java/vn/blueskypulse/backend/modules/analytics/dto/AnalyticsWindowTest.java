package vn.blueskypulse.backend.modules.analytics.dto;

import static org.assertj.core.api.Assertions.*;

import org.junit.jupiter.api.Test;
import org.springframework.util.LinkedMultiValueMap;
import vn.blueskypulse.backend.common.exception.ApiException;

class AnalyticsWindowTest {
  @Test
  void preservesExactMinuteWindowAndRejectsUnsupportedInputs() {
    var parameters = new LinkedMultiValueMap<String, String>();
    parameters.add("from", "2026-11-01T00:30:00Z");
    parameters.add("to", "2026-11-01T01:30:00Z");
    parameters.add("bucket", "hour");
    var window = AnalyticsWindow.parse(parameters);
    assertThat(window.from().toString()).isEqualTo("2026-11-01T00:30:00Z");
    assertThat(window.timezone()).isEqualTo("Asia/Ho_Chi_Minh");
    parameters.set("from", "2026-11-01T00:30:00.000001Z");
    assertThatThrownBy(() -> AnalyticsWindow.parse(parameters)).isInstanceOf(ApiException.class);
    parameters.set("from", "2026-11-01T00:30:00Z");
    parameters.set("timezone", "+07:00");
    assertThatThrownBy(() -> AnalyticsWindow.parse(parameters)).isInstanceOf(ApiException.class);
  }
}
