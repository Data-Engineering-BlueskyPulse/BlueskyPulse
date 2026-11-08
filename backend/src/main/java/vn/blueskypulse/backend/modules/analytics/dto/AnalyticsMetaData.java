package vn.blueskypulse.backend.modules.analytics.dto;

import java.time.Instant;
import java.util.List;

public record AnalyticsMetaData(
    boolean available,
    String reason,
    Capabilities capabilities,
    Defaults defaults,
    Bounds fixture_bounds) {
  public record Defaults(
      String kind,
      List<String> labels,
      Instant from,
      Instant to,
      String bucket,
      String timezone,
      int top_n) {}

  public record Capabilities(
      boolean br1,
      boolean evidence,
      boolean watchlists,
      boolean top_posts,
      boolean languages,
      boolean authors,
      boolean activity_hours) {}

  public record Bounds(Instant from, Instant to) {}
}
