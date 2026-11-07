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
    Coverage coverage,
    Object pending,
    Object processing_progress,
    Object config_snapshot,
    Object config_applied) {
  public record Window(Instant from, Instant to, String timezone, String bucket) {}

  public record Coverage(String status, List<Object> gaps) {}
}
