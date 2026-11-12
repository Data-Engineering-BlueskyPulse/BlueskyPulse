package vn.blueskypulse.backend.modules.analytics.dto;

import java.time.Instant;
import java.util.*;

public record AnalyticsMeta(
    UUID workspace_id,
    String source_mode,
    String fixture_id,
    Window window,
    String unit,
    Instant last_updated_at,
    Coverage coverage) {
  public record Window(Instant from, Instant to, String timezone, String bucket) {}

  public record Coverage(String status, List<Object> gaps) {}

  public AnalyticsMeta withCoverage(Coverage measured) {
    return new AnalyticsMeta(
        workspace_id, source_mode, fixture_id, window, unit, last_updated_at, measured);
  }
}
