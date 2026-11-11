package vn.blueskypulse.backend.modules.analytics.clickhouse;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;

/**
 * One minute or hour of a requested window. {@code start} is the rollup key; {@code from} and
 * {@code to} are the part inside the window. A bucket cut by the window or not yet over is partial.
 */
public record TimeBucket(Instant start, Instant from, Instant to, boolean clipped, String status) {
  public static List<TimeBucket> between(
      Instant windowFrom, Instant windowTo, String bucket, Instant now) {
    long step = bucket.equals("hour") ? 3600 : 60;
    var buckets = new ArrayList<TimeBucket>();
    Instant start = Instant.ofEpochSecond(Math.floorDiv(windowFrom.getEpochSecond(), step) * step);
    for (; start.isBefore(windowTo); start = start.plusSeconds(step)) {
      Instant end = start.plusSeconds(step);
      Instant from = start.isBefore(windowFrom) ? windowFrom : start;
      Instant to = end.isAfter(windowTo) ? windowTo : end;
      boolean isClipped = !from.equals(start) || !to.equals(end);
      buckets.add(
          new TimeBucket(
              start, from, to, isClipped, isClipped || end.isAfter(now) ? "partial" : "complete"));
    }
    return List.copyOf(buckets);
  }

  /** "partial" when any bucket is, otherwise "complete". */
  public static String overallStatus(List<TimeBucket> buckets) {
    return buckets.stream().anyMatch(bucket -> bucket.status().equals("partial"))
        ? "partial"
        : "complete";
  }

  /** The hour rollups only answer windows made of whole hours. */
  public static boolean isWholeHours(Instant from, Instant to) {
    return from.equals(from.truncatedTo(ChronoUnit.HOURS))
        && to.equals(to.truncatedTo(ChronoUnit.HOURS));
  }
}
