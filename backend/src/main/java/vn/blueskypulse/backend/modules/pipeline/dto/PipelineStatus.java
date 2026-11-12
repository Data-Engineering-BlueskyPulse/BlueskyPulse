package vn.blueskypulse.backend.modules.pipeline.dto;

import com.fasterxml.jackson.annotation.JsonValue;
import java.time.Instant;
import java.util.List;
import java.util.Map;

/** What the dashboard shows about the data pipeline: one state per stage and an overall state. */
public record PipelineStatus(
    State overall, Instant checked_at, Instant data_through, List<Component> components) {

  /** From best to worst, so the overall state is the maximum; sent as the lowercase name. */
  public enum State {
    HEALTHY,
    PAUSED,
    UNKNOWN,
    DELAYED,
    STOPPED;

    @JsonValue
    public String json() {
      return name().toLowerCase(java.util.Locale.ROOT);
    }
  }

  public record Component(
      String id,
      State status,
      Instant last_seen_at,
      String reason,
      String message,
      Map<String, Object> details) {}
}
