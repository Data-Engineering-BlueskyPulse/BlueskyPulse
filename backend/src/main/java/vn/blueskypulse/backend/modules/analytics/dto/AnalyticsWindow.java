package vn.blueskypulse.backend.modules.analytics.dto;

import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.util.MultiValueMap;
import vn.blueskypulse.backend.common.exception.ApiException;

public record AnalyticsWindow(Instant from, Instant to, String bucket, String timezone) {
  private static final Pattern UTC_TIMESTAMP =
      Pattern.compile("\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d{1,6})?Z");

  public static AnalyticsWindow parse(MultiValueMap<String, String> parameters) {
    Instant from = timestamp(parameters.getFirst("from"), "from");
    Instant to = timestamp(parameters.getFirst("to"), "to");
    if (!from.isBefore(to) || Duration.between(from, to).compareTo(Duration.ofDays(7)) > 0)
      throw invalid("to");
    String bucket = parameters.getFirst("bucket");
    if (!"hour".equals(bucket) && !"minute".equals(bucket)) throw invalid("bucket");
    return new AnalyticsWindow(from, to, bucket, timezone(parameters.getFirst("timezone")));
  }

  public long bucketSeconds() {
    return bucket.equals("hour") ? 3600 : 60;
  }

  public Instant firstBucketStart() {
    return Instant.ofEpochSecond(
        Math.floorDiv(from.getEpochSecond(), bucketSeconds()) * bucketSeconds());
  }

  public void validatePointBudget(int seriesCount) {
    long count =
        (to.getEpochSecond() - firstBucketStart().getEpochSecond() + bucketSeconds() - 1)
            / bucketSeconds();
    if (count * Math.max(seriesCount, 1) > 10000)
      throw new ApiException(
          400, "TOO_MANY_POINTS", "Reduce the time window or select hourly buckets.");
  }

  public static ApiException invalid(String field) {
    return new ApiException(
        400,
        "VALIDATION_ERROR",
        "Invalid parameter.",
        Map.of(field, "Check the value or allowed limits."));
  }

  private static Instant timestamp(String value, String field) {
    try {
      if (value == null || !UTC_TIMESTAMP.matcher(value).matches()) throw invalid(field);
      Instant instant = Instant.parse(value);
      if (!instant.equals(instant.truncatedTo(ChronoUnit.MINUTES))) throw invalid(field);
      return instant;
    } catch (DateTimeException exception) {
      throw invalid(field);
    }
  }

  private static String timezone(String value) {
    if (value == null) return "Asia/Ho_Chi_Minh";
    try {
      if (!ZoneId.getAvailableZoneIds().contains(value) || value.startsWith("SystemV/"))
        throw invalid("timezone");
      ZoneId.of(value);
      return value;
    } catch (DateTimeException exception) {
      throw invalid("timezone");
    }
  }
}
