package vn.blueskypulse.backend.modules.watchlist.service;

import java.util.Set;
import org.springframework.util.MultiValueMap;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsWindow;

public record WatchlistQuery(String watchlistId, AnalyticsWindow window, int offset, int limit) {
  public static WatchlistQuery series(String id, MultiValueMap<String, String> parameters) {
    validateNames(parameters, Set.of("from", "to", "bucket", "timezone"));
    return parse(id, parameters);
  }

  public static WatchlistQuery evidence(String id, MultiValueMap<String, String> parameters) {
    validateNames(parameters, Set.of("from", "to", "bucket", "timezone", "offset", "limit"));
    return parse(id, parameters);
  }

  public static void validateNames(MultiValueMap<String, String> parameters, Set<String> names) {
    for (String key : parameters.keySet()) {
      if (!names.contains(key) || parameters.get(key).size() != 1)
        throw AnalyticsWindow.invalid(key);
    }
  }

  private static WatchlistQuery parse(String id, MultiValueMap<String, String> parameters) {
    if (id == null || !id.matches("[a-z][a-z0-9_-]{0,63}"))
      throw AnalyticsWindow.invalid("watchlist_id");
    AnalyticsWindow window = AnalyticsWindow.parse(parameters);
    window.validatePointBudget(1);
    int offset = integer(parameters, "offset", 0), limit = integer(parameters, "limit", 20);
    if (offset < 0 || offset > 10000) throw AnalyticsWindow.invalid("offset");
    if (!Set.of(20, 50).contains(limit)) throw AnalyticsWindow.invalid("limit");
    return new WatchlistQuery(id, window, offset, limit);
  }

  private static int integer(MultiValueMap<String, String> parameters, String field, int fallback) {
    String value = parameters.getFirst(field);
    if (value == null) return fallback;
    try {
      return Integer.parseInt(value);
    } catch (NumberFormatException exception) {
      throw AnalyticsWindow.invalid(field);
    }
  }
}
