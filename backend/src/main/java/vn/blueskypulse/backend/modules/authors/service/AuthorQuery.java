package vn.blueskypulse.backend.modules.authors.service;

import java.util.*;
import java.util.regex.Pattern;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsWindow;

public record AuthorQuery(
    AnalyticsWindow window, String topicId, String metric, int topN, String authorDid) {
  private static final Set<String> COMMON = Set.of("topic_id", "from", "to", "timezone");
  private static final Set<String> METRICS =
      Set.of("new_post_count", "interaction_count", "distinct_engagers");
  private static final Pattern DID =
      Pattern.compile(
          "did:[a-z0-9]+:(?:[A-Za-z0-9._-]|%[0-9A-Fa-f]{2}|:)*(?:[A-Za-z0-9._-]|%[0-9A-Fa-f]{2})");

  public static AuthorQuery ranking(MultiValueMap<String, String> parameters) {
    var allowed = new HashSet<>(COMMON);
    allowed.addAll(Set.of("metric", "top_n"));
    validateNames(parameters, allowed);
    String metric =
        parameters.containsKey("metric") ? parameters.getFirst("metric") : "interaction_count";
    if (!METRICS.contains(metric)) throw AnalyticsWindow.invalid("metric");
    String top = parameters.getFirst("top_n");
    if (top != null && !Set.of("5", "10", "20").contains(top))
      throw AnalyticsWindow.invalid("top_n");
    return parse(parameters, metric, top == null ? 10 : Integer.parseInt(top), null);
  }

  public static AuthorQuery series(MultiValueMap<String, String> parameters) {
    var allowed = new HashSet<>(COMMON);
    allowed.add("author_did");
    validateNames(parameters, allowed);
    String author = parameters.getFirst("author_did");
    if (!isDid(author)) throw AnalyticsWindow.invalid("author_did");
    return parse(parameters, null, 0, author);
  }

  public static boolean isDid(String value) {
    return value != null && value.length() <= 512 && DID.matcher(value).matches();
  }

  public static void validateNames(MultiValueMap<String, String> parameters, Set<String> allowed) {
    for (var entry : parameters.entrySet())
      if (!allowed.contains(entry.getKey()) || entry.getValue().size() != 1)
        throw AnalyticsWindow.invalid(entry.getKey());
  }

  private static AuthorQuery parse(
      MultiValueMap<String, String> parameters, String metric, int topN, String author) {
    String topic = parameters.getFirst("topic_id");
    if (topic == null || topic.isBlank() || topic.length() > 256)
      throw AnalyticsWindow.invalid("topic_id");
    var windowParameters = new LinkedMultiValueMap<>(parameters);
    windowParameters.set("bucket", "hour");
    var window = AnalyticsWindow.parse(windowParameters);
    window.validatePointBudget(1);
    return new AuthorQuery(window, topic, metric, topN, author);
  }
}
