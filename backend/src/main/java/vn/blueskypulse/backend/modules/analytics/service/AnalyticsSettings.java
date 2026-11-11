package vn.blueskypulse.backend.modules.analytics.service;

import java.util.function.Supplier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import vn.blueskypulse.backend.modules.analytics.clickhouse.ClickHouseSettings;

@Component
public class AnalyticsSettings {
  private final String mode;
  private final ClickHouseSettings clickHouse;

  public AnalyticsSettings(
      @Value("${app.analytics.mode:live}") String mode, ClickHouseSettings clickHouse) {
    if (!mode.equals("live") && !mode.equals("fixture"))
      throw new IllegalArgumentException("Invalid analytics mode");
    this.mode = mode;
    this.clickHouse = clickHouse;
  }

  /** Live mode reads ClickHouse once it is configured and reports "not connected" until then. */
  public <T> T source(Supplier<T> fixture, Supplier<T> live, Supplier<T> notConnected) {
    if (mode.equals("fixture")) return fixture.get();
    return clickHouse.isConfigured() ? live.get() : notConnected.get();
  }

  /** Only the synthetic demo data is known to be complete; live coverage is not measured. */
  public String coverageOf(boolean isSourceAvailable) {
    return isSourceAvailable && mode.equals("fixture") ? "complete" : "unknown";
  }

  @org.springframework.context.annotation.Bean
  public java.time.Clock analyticsClock() {
    return java.time.Clock.systemUTC();
  }

  public String mode() {
    return mode;
  }
}
