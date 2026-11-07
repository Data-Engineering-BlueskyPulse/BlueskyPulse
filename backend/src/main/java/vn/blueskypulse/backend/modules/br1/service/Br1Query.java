package vn.blueskypulse.backend.modules.br1.service;

import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.util.MultiValueMap;
import vn.blueskypulse.backend.common.exception.ApiException;

public record Br1Query(
    String kind,
    Instant from,
    Instant to,
    String bucket,
    String timezone,
    List<String> labels,
    int topN,
    String label,
    int offset,
    int limit) {
  private static final String DEFAULT_TIMEZONE = "Asia/Ho_Chi_Minh";
  private static final Duration MAX_WINDOW = Duration.ofDays(7);
  private static final int MAX_LABELS = 5;
  private static final int MAX_POINTS = 10000;
  private static final int MAX_OFFSET = 10000;
  private static final Set<Integer> TOP_SIZES = Set.of(5, 10, 20);
  private static final Set<Integer> PAGE_SIZES = Set.of(20, 50);
  private static final Pattern UTC_TIMESTAMP =
      Pattern.compile("\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d{1,6})?Z");

  public static Br1Query parse(MultiValueMap<String, String> parameters, String endpoint) {
    validateParameterNames(parameters, endpoint);
    String kind = parseChoice(parameters, "kind", Set.of("topic", "hashtag"));
    if (endpoint.equals("labels")) {
      return new Br1Query(kind, null, null, null, null, List.of(), 0, null, 0, 20);
    }

    TimeWindow window = parseTimeWindow(parameters);
    String bucket = parseChoice(parameters, "bucket", Set.of("minute", "hour"));
    String timezone = parseTimezone(parameters);
    List<String> labels = parseLabels(parameters, endpoint);
    if (endpoint.equals("series")) validatePointBudget(window, bucket, labels.size());
    int topN = endpoint.equals("top") ? parseRequiredInteger(parameters, "top_n") : 10;
    if (!TOP_SIZES.contains(topN)) throw invalid("top_n");
    int offset = parseIntegerOrDefault(parameters, "offset", 0);
    if (offset < 0 || offset > MAX_OFFSET) throw invalid("offset");
    int limit = parseIntegerOrDefault(parameters, "limit", 20);
    if (!PAGE_SIZES.contains(limit)) throw invalid("limit");
    String label = parameters.getFirst("label");
    if (endpoint.equals("evidence") && (label == null || label.isBlank())) throw invalid("label");
    return new Br1Query(
        kind, window.from(), window.to(), bucket, timezone, labels, topN, label, offset, limit);
  }

  public static ApiException invalid(String field) {
    return new ApiException(
        400,
        "VALIDATION_ERROR",
        "Invalid parameter.",
        Map.of(field, "Check the value or allowed limits."));
  }

  private static void validateParameterNames(
      MultiValueMap<String, String> parameters, String endpoint) {
    Set<String> allowedNames = new HashSet<>(Set.of("kind"));
    if (!endpoint.equals("labels")) allowedNames.addAll(Set.of("from", "to", "bucket", "timezone"));
    if (endpoint.equals("series")) allowedNames.add("labels");
    if (endpoint.equals("top")) allowedNames.add("top_n");
    if (endpoint.equals("evidence")) allowedNames.addAll(Set.of("label", "offset", "limit"));
    for (String name : parameters.keySet()) {
      if (!allowedNames.contains(name)
          || (!name.equals("labels") && parameters.get(name).size() != 1)) throw invalid(name);
    }
  }

  private static String parseChoice(
      MultiValueMap<String, String> parameters, String field, Set<String> choices) {
    String value = parameters.getFirst(field);
    if (value == null || !choices.contains(value)) throw invalid(field);
    return value;
  }

  private record TimeWindow(Instant from, Instant to) {}

  private static TimeWindow parseTimeWindow(MultiValueMap<String, String> parameters) {
    Instant from = parseTimestamp(parameters.getFirst("from"), "from");
    Instant to = parseTimestamp(parameters.getFirst("to"), "to");
    if (!from.isBefore(to) || Duration.between(from, to).compareTo(MAX_WINDOW) > 0)
      throw invalid("to");
    return new TimeWindow(from, to);
  }

  private static Instant parseTimestamp(String value, String field) {
    try {
      if (value == null || !UTC_TIMESTAMP.matcher(value).matches()) throw invalid(field);
      Instant timestamp = Instant.parse(value);
      if (!timestamp.equals(timestamp.truncatedTo(ChronoUnit.MINUTES))) throw invalid(field);
      return timestamp;
    } catch (DateTimeException exception) {
      throw invalid(field);
    }
  }

  private static String parseTimezone(MultiValueMap<String, String> parameters) {
    String timezone = parameters.getFirst("timezone");
    if (timezone == null) return DEFAULT_TIMEZONE;
    try {
      if (!ZoneId.getAvailableZoneIds().contains(timezone) || timezone.startsWith("SystemV/"))
        throw invalid("timezone");
      ZoneId.of(timezone);
      return timezone;
    } catch (DateTimeException exception) {
      throw invalid("timezone");
    }
  }

  private static List<String> parseLabels(
      MultiValueMap<String, String> parameters, String endpoint) {
    List<String> labels = List.copyOf(parameters.getOrDefault("labels", List.of()));
    if (endpoint.equals("series")
        && (labels.isEmpty()
            || labels.size() > MAX_LABELS
            || new HashSet<>(labels).size() != labels.size())) throw invalid("labels");
    return labels;
  }

  private static void validatePointBudget(TimeWindow window, String bucket, int labelCount) {
    long bucketSeconds = bucket.equals("hour") ? 3600 : 60;
    long firstBucketStart =
        Math.floorDiv(window.from().getEpochSecond(), bucketSeconds) * bucketSeconds;
    // Include the clipped first bucket and round up the exclusive window end.
    long bucketCount =
        (window.to().getEpochSecond() - firstBucketStart + bucketSeconds - 1) / bucketSeconds;
    if (bucketCount * Math.max(labelCount, 1) > MAX_POINTS)
      throw new ApiException(
          400, "TOO_MANY_POINTS", "Reduce the time window or select hourly buckets.");
  }

  private static int parseIntegerOrDefault(
      MultiValueMap<String, String> parameters, String field, int defaultValue) {
    if (parameters.getFirst(field) == null) return defaultValue;
    return parseRequiredInteger(parameters, field);
  }

  private static int parseRequiredInteger(MultiValueMap<String, String> parameters, String field) {
    String value = parameters.getFirst(field);
    if (value == null) throw invalid(field);
    try {
      return Integer.parseInt(value);
    } catch (NumberFormatException exception) {
      throw invalid(field);
    }
  }
}
