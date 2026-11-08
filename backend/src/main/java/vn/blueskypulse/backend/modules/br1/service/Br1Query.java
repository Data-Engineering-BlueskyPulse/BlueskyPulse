package vn.blueskypulse.backend.modules.br1.service;

import java.time.*;
import java.util.*;
import org.springframework.util.MultiValueMap;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsWindow;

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
  private static final int MAX_LABELS = 5;
  private static final int MAX_OFFSET = 10000;
  private static final Set<Integer> TOP_SIZES = Set.of(5, 10, 20);
  private static final Set<Integer> PAGE_SIZES = Set.of(20, 50);

  public static Br1Query parse(MultiValueMap<String, String> parameters, String endpoint) {
    validateParameterNames(parameters, endpoint);
    String kind = parseChoice(parameters, "kind", Set.of("topic", "hashtag"));
    if (endpoint.equals("labels")) {
      return new Br1Query(kind, null, null, null, null, List.of(), 0, null, 0, 20);
    }

    AnalyticsWindow window = AnalyticsWindow.parse(parameters);
    String bucket = window.bucket();
    String timezone = window.timezone();
    List<String> labels = parseLabels(parameters, endpoint);
    if (endpoint.equals("series")) window.validatePointBudget(labels.size());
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

  private static List<String> parseLabels(
      MultiValueMap<String, String> parameters, String endpoint) {
    List<String> labels = List.copyOf(parameters.getOrDefault("labels", List.of()));
    if (endpoint.equals("series")
        && (labels.isEmpty()
            || labels.size() > MAX_LABELS
            || new HashSet<>(labels).size() != labels.size())) throw invalid("labels");
    return labels;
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
