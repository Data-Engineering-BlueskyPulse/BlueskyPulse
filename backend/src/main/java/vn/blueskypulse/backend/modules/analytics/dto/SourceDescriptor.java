package vn.blueskypulse.backend.modules.analytics.dto;

import java.time.Instant;

/** Whether an analytics source can be read and the time range it stores. */
public record SourceDescriptor(boolean available, String fixture_id, Instant from, Instant to) {
  public static SourceDescriptor unavailable() {
    return new SourceDescriptor(false, null, null, null);
  }

  /** The stored range shown to viewers; null while the source cannot be read. */
  public Bounds bounds() {
    return available ? new Bounds(from, to) : null;
  }
}
