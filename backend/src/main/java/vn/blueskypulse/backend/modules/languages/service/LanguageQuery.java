package vn.blueskypulse.backend.modules.languages.service;

import java.util.*;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsWindow;

public record LanguageQuery(
    AnalyticsWindow window, String scope, String label, List<String> langs, int topN) {
  private static final Set<String> COMMON = Set.of("from", "to", "scope", "label", "timezone");

  public static LanguageQuery comparison(MultiValueMap<String, String> parameters) {
    var allowed = new HashSet<>(COMMON);
    allowed.add("langs");
    validateNames(parameters, allowed);
    List<String> langs = parameters.get("langs");
    if (langs == null
        || langs.isEmpty()
        || langs.size() > 5
        || new HashSet<>(langs).size() != langs.size()
        || langs.stream().anyMatch(code -> code == null || !code.matches("[a-z]{2,3}|unknown")))
      throw AnalyticsWindow.invalid("langs");
    return parse(parameters, List.copyOf(langs), 10);
  }

  public static LanguageQuery topHashtags(MultiValueMap<String, String> parameters) {
    var allowed = new HashSet<>(COMMON);
    allowed.addAll(Set.of("lang", "top_n"));
    validateNames(parameters, allowed);
    String lang = parameters.getFirst("lang");
    if (lang == null || !lang.matches("[a-z]{2,3}|unknown")) throw AnalyticsWindow.invalid("lang");
    String top = parameters.getFirst("top_n");
    if (top != null && !Set.of("5", "10", "20").contains(top))
      throw AnalyticsWindow.invalid("top_n");
    return parse(parameters, List.of(lang), top == null ? 10 : Integer.parseInt(top));
  }

  public static void validateNames(MultiValueMap<String, String> parameters, Set<String> allowed) {
    for (var entry : parameters.entrySet())
      if (!allowed.contains(entry.getKey())
          || (!entry.getKey().equals("langs") && entry.getValue().size() != 1))
        throw AnalyticsWindow.invalid(entry.getKey());
  }

  private static LanguageQuery parse(
      MultiValueMap<String, String> parameters, List<String> langs, int topN) {
    String scope = parameters.containsKey("scope") ? parameters.getFirst("scope") : "all";
    if (!Set.of("all", "topic").contains(scope)) throw AnalyticsWindow.invalid("scope");
    String label = parameters.getFirst("label");
    if (scope.equals("all")
        ? parameters.containsKey("label")
        : label == null || label.isBlank() || label.length() > 256)
      throw AnalyticsWindow.invalid("label");
    var windowParameters = new LinkedMultiValueMap<>(parameters);
    windowParameters.set("bucket", "hour");
    var window = AnalyticsWindow.parse(windowParameters);
    window.validatePointBudget(langs.size());
    return new LanguageQuery(window, scope, label, langs, topN);
  }
}
