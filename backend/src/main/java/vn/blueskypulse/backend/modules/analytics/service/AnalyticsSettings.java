package vn.blueskypulse.backend.modules.analytics.service;

import java.time.Clock;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsMeta;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsWindow;
import vn.blueskypulse.backend.modules.analytics.dto.SourceDescriptor;

@Component
public class AnalyticsSettings {
  private final String mode;
  private final Clock clock;

  public AnalyticsSettings(@Value("${app.analytics.mode:live}") String mode, Clock clock) {
    if (!mode.equals("live") && !mode.equals("fixture"))
      throw new IllegalArgumentException("Invalid analytics mode");
    this.mode = mode;
    this.clock = clock;
  }

  /**
   * Live mode always reads ClickHouse; while it is not configured every query is rejected as "not
   * connected", so the live source describes itself as unavailable.
   */
  public <T> T source(Supplier<T> fixture, Supplier<T> live) {
    return mode.equals("fixture") ? fixture.get() : live.get();
  }

  /** Only the synthetic demo data is known to be complete; live coverage is not measured. */
  public String coverageOf(boolean isSourceAvailable) {
    return isSourceAvailable && mode.equals("fixture") ? "complete" : "unknown";
  }

  /** The meta block of an analytics response; {@code window} is null for window-less reads. */
  public AnalyticsMeta meta(
      UUID workspace, SourceDescriptor source, AnalyticsWindow window, String unit) {
    return new AnalyticsMeta(
        workspace,
        mode,
        source.fixture_id(),
        window == null
            ? null
            : new AnalyticsMeta.Window(
                window.from(), window.to(), window.timezone(), window.bucket()),
        unit,
        clock.instant(),
        new AnalyticsMeta.Coverage(coverageOf(source.available()), List.of()));
  }

  public String mode() {
    return mode;
  }
}
