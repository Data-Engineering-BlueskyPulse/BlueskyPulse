package vn.blueskypulse.backend.modules.posts.service;

import java.util.*;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsWindow;
import vn.blueskypulse.backend.modules.posts.dto.TopPostsDtos.*;

public record TopPostsQuery(
    AnalyticsWindow window,
    String scope,
    String label,
    int topN,
    Weights weights,
    String subjectUri) {
  private static final Set<String> COMMON =
      Set.of(
          "from",
          "to",
          "scope",
          "label",
          "timezone",
          "weight_like",
          "weight_repost",
          "weight_reply",
          "weight_quote");

  public static TopPostsQuery ranking(MultiValueMap<String, String> parameters) {
    return parse(parameters, "top_n");
  }

  public static TopPostsQuery detail(MultiValueMap<String, String> parameters) {
    return parse(parameters, "subject_uri");
  }

  public static void validateNames(MultiValueMap<String, String> parameters, Set<String> allowed) {
    for (String key : parameters.keySet())
      if (!allowed.contains(key) || parameters.get(key).size() != 1)
        throw AnalyticsWindow.invalid(key);
  }

  public static boolean isPostUri(String value) {
    return value != null
        && value.length() <= 2048
        && value.matches(
            "at://did:[a-z0-9]+:[A-Za-z0-9._:-]+/app\\.bsky\\.feed\\.post/[A-Za-z0-9._~:-]+");
  }

  private static TopPostsQuery parse(
      MultiValueMap<String, String> parameters, String operationParameter) {
    var allowed = new HashSet<>(COMMON);
    allowed.add(operationParameter);
    validateNames(parameters, allowed);
    var windowParameters = new LinkedMultiValueMap<String, String>(parameters);
    windowParameters.set("bucket", "minute");
    var window = AnalyticsWindow.parse(windowParameters);
    String scope = parseScope(parameters);
    String label = parseLabel(parameters, scope);
    Weights weights = parseWeights(parameters);
    int topN = parseInteger(parameters, "top_n", 10);
    if (!Set.of(5, 10, 20).contains(topN)) throw AnalyticsWindow.invalid("top_n");
    String subjectUri = parameters.getFirst("subject_uri");
    if (operationParameter.equals("subject_uri") && !isPostUri(subjectUri))
      throw AnalyticsWindow.invalid("subject_uri");
    return new TopPostsQuery(window, scope, label, topN, weights, subjectUri);
  }

  private static String parseScope(MultiValueMap<String, String> parameters) {
    String scope = parameters.containsKey("scope") ? parameters.getFirst("scope") : "all";
    if (!Set.of("all", "topic", "hashtag").contains(scope)) throw AnalyticsWindow.invalid("scope");
    return scope;
  }

  private static String parseLabel(MultiValueMap<String, String> parameters, String scope) {
    String label = parameters.getFirst("label");
    if (scope.equals("all")
        ? parameters.containsKey("label")
        : label == null || label.isBlank() || label.length() > 256)
      throw AnalyticsWindow.invalid("label");
    return label;
  }

  private static Weights parseWeights(MultiValueMap<String, String> parameters) {
    var weights =
        new Weights(
            parseInteger(parameters, "weight_like", 1),
                parseInteger(parameters, "weight_repost", 1),
            parseInteger(parameters, "weight_reply", 1),
                parseInteger(parameters, "weight_quote", 1));
    if (weights.like() + weights.repost() + weights.reply() + weights.quote() == 0)
      throw AnalyticsWindow.invalid("weights");
    return weights;
  }

  private static int parseInteger(
      MultiValueMap<String, String> parameters, String field, int fallback) {
    if (!parameters.containsKey(field)) return fallback;
    String value = parameters.getFirst(field);
    if (value == null || !value.matches("[0-9]{1,3}")) throw AnalyticsWindow.invalid(field);
    int number = Integer.parseInt(value);
    if (number > 100) throw AnalyticsWindow.invalid(field);
    return number;
  }
}
