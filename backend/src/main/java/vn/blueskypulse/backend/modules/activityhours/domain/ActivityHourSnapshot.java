package vn.blueskypulse.backend.modules.activityhours.domain;

import java.time.Instant;
import java.util.*;
import vn.blueskypulse.backend.modules.activityhours.dto.ActivityHourDtos.Scope;

public record ActivityHourSnapshot(Scope scope, List<Hour> hours) {
  public ActivityHourSnapshot {
    hours = List.copyOf(hours);
  }

  public record Hour(Instant from, long posts, long interactions, String status, String reason) {}

  public record Interval(Instant from, Instant to) {}

  /** Tracking must cover the full hour; adjacent intervals may jointly prove coverage. */
  public static String tracking(List<Interval> intervals, Instant from) {
    Instant to = from.plusSeconds(3600), cursor = from;
    boolean overlap = false;
    for (var interval : intervals.stream().sorted(Comparator.comparing(Interval::from)).toList()) {
      if (!interval.to().isAfter(from) || !interval.from().isBefore(to)) continue;
      overlap = true;
      if (interval.from().isAfter(cursor)) return "partial";
      if (interval.to().isAfter(cursor)) cursor = interval.to();
      if (!cursor.isBefore(to)) return "complete";
    }
    return overlap ? "partial" : "outside_tracking";
  }
}
