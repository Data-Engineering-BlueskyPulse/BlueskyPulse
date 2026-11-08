package vn.blueskypulse.backend.modules.activityhours.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

public final class ActivityHourDtos {
  private ActivityHourDtos() {}

  public record Scope(String kind, String value) {}

  public record Label(String id, String name) {}

  public record Catalogue(List<Label> languages, List<Label> hashtags, List<Label> topics) {}

  public record Descriptor(boolean available, String fixture_id, Instant from, Instant to) {}

  public record Bounds(Instant from, Instant to) {}

  public record Defaults(
      String kind,
      String value,
      Instant from,
      Instant to,
      String timezone,
      String metric,
      int top_n) {}

  public record Limits(int min_hours, int max_hours, int min_covered_hours) {}

  public record Capabilities(boolean heatmap, boolean occurrences) {}

  public record Source(
      boolean available,
      String reason,
      Capabilities capabilities,
      Defaults defaults,
      Bounds fixture_bounds,
      List<String> supported_timezones,
      Limits limits) {}

  public record Counts(Long new_post_count, Long interaction_count) {}

  public record Cell(
      int weekday,
      int hour,
      int covered_occurrences,
      int excluded_occurrences,
      String status,
      Counts totals,
      BigDecimal avg_posts_per_occurrence,
      BigDecimal avg_interactions_per_occurrence) {}

  public record CoverageSummary(
      int covered_hours,
      int partial_hours,
      int unknown_hours,
      int outside_tracking_hours,
      int requested_hours) {}

  public record Heatmap(
      Scope scope,
      String metric,
      int top_n,
      boolean ranking_available,
      String reason,
      CoverageSummary coverage,
      List<Cell> cells,
      List<Cell> top) {}

  public record Occurrence(
      Instant from,
      Instant to,
      String local_from,
      String utc_offset,
      String status,
      String reason,
      Long new_post_count,
      Long interaction_count) {}

  public record Occurrences(
      Scope scope,
      Cell cell,
      CoverageSummary coverage,
      boolean ranking_available,
      String reason,
      List<Occurrence> items) {}

  public record Gap(Instant from, Instant to, String status, String reason) {}
}
