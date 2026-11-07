package vn.blueskypulse.backend.modules.analytics.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public class AnalyticsSettings {
  private final String mode;

  public AnalyticsSettings(@Value("${app.analytics.mode:live}") String mode) {
    if (!mode.equals("live") && !mode.equals("fixture"))
      throw new IllegalArgumentException("Invalid analytics mode");
    this.mode = mode;
  }

  @org.springframework.context.annotation.Bean
  public java.time.Clock analyticsClock() {
    return java.time.Clock.systemUTC();
  }

  public String mode() {
    return mode;
  }
}
