package vn.blueskypulse.backend.modules.activityhours.service;

import java.time.*;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.util.MultiValueMap;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.activityhours.dto.ActivityHourDtos.Scope;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsWindow;

public record ActivityHourQuery(
    AnalyticsWindow window, Scope scope, String metric, int topN, int weekday, int hour) {
  public static final List<String> ZONES = List.of("UTC", "Asia/Ho_Chi_Minh", "America/New_York");
  private static final Set<String> BASE = Set.of("kind", "value", "from", "to", "timezone");
  private static final Pattern UTC =
      Pattern.compile("\\d{4}-\\d{2}-\\d{2}T\\d{2}:00:00(?:\\.0{1,6})?Z");

  public static ActivityHourQuery heatmap(MultiValueMap<String, String> p) {
    names(p, Set.of("metric", "top_n"));
    String metric = p.containsKey("metric") ? p.getFirst("metric") : "new_post_count";
    if (!Set.of("new_post_count", "interaction_count").contains(metric))
      throw AnalyticsWindow.invalid("metric");
    String top = p.getFirst("top_n");
    if (top != null && !Set.of("5", "10").contains(top)) throw AnalyticsWindow.invalid("top_n");
    return parse(p, metric, top == null ? 10 : Integer.parseInt(top), 0, 0);
  }

  public static ActivityHourQuery occurrences(MultiValueMap<String, String> p) {
    names(p, Set.of("weekday", "hour"));
    return parse(p, "new_post_count", 10, integer(p, "weekday", 1, 7), integer(p, "hour", 0, 23));
  }

  public static void empty(MultiValueMap<String, String> p) {
    for (String key : p.keySet()) throw AnalyticsWindow.invalid(key);
  }

  private static void names(MultiValueMap<String, String> p, Set<String> extra) {
    for (var entry : p.entrySet())
      if ((!BASE.contains(entry.getKey()) && !extra.contains(entry.getKey()))
          || entry.getValue().size() != 1) throw AnalyticsWindow.invalid(entry.getKey());
  }

  private static ActivityHourQuery parse(
      MultiValueMap<String, String> p, String metric, int top, int weekday, int hour) {
    String kind = p.getFirst("kind"), value = p.getFirst("value");
    if (kind == null || !Set.of("all", "language", "hashtag", "topic").contains(kind))
      throw AnalyticsWindow.invalid("kind");
    if (kind.equals("all")
        ? p.containsKey("value")
        : value == null || value.isBlank() || value.length() > 256)
      throw AnalyticsWindow.invalid("value");
    Instant from = timestamp(p.getFirst("from"), "from"), to = timestamp(p.getFirst("to"), "to");
    long hours = Duration.between(from, to).toHours();
    if (hours < 168 || hours > 1344) throw AnalyticsWindow.invalid("to");
    String zone = p.getFirst("timezone");
    if (zone == null || !ZONES.contains(zone))
      throw new ApiException(
          400,
          "TIMEZONE_UNSUPPORTED",
          "Choose a supported activity timezone.",
          Map.of("timezone", "Choose UTC, Asia/Ho_Chi_Minh or America/New_York."));
    return new ActivityHourQuery(
        new AnalyticsWindow(from, to, "hour", zone),
        new Scope(kind, value),
        metric,
        top,
        weekday,
        hour);
  }

  private static Instant timestamp(String value, String field) {
    try {
      if (value == null || !UTC.matcher(value).matches()) throw AnalyticsWindow.invalid(field);
      return Instant.parse(value);
    } catch (DateTimeException error) {
      throw AnalyticsWindow.invalid(field);
    }
  }

  private static int integer(MultiValueMap<String, String> p, String field, int min, int max) {
    String value = p.getFirst(field);
    if (value == null || !value.matches("0|[1-9][0-9]?")) throw AnalyticsWindow.invalid(field);
    int number = Integer.parseInt(value);
    if (number < min || number > max) throw AnalyticsWindow.invalid(field);
    return number;
  }
}
