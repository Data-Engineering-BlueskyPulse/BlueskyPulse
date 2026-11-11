package vn.blueskypulse.backend.modules.analytics.clickhouse;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Selectable labels of a live source as id → display name: the shared catalogue first, then ids
 * that only exist in stored data (for example a hashtag tracked in the past).
 */
public final class LiveLabels {
  private static final int STORED_LABEL_LIMIT = 1000;

  private LiveLabels() {}

  /** {@code table} and {@code column} are constants of the calling adapter, never input. */
  public static Map<String, String> topics(LiveAnalytics live, String table, String column) {
    var names = new LinkedHashMap<String, String>();
    live.catalogue().topics().forEach(topic -> names.put(topic.id(), topic.name()));
    stored(live, table, column).forEach(id -> names.putIfAbsent(id, id));
    return names;
  }

  public static Map<String, String> hashtags(LiveAnalytics live, String table, String column) {
    var names = new LinkedHashMap<String, String>();
    live.catalogue().hashtags().forEach(tag -> names.put(tag.hashtag(), "#" + tag.hashtag()));
    stored(live, table, column).forEach(id -> names.putIfAbsent(id, "#" + id));
    return names;
  }

  public static Map<String, String> watchlists(LiveAnalytics live, String table, String column) {
    var names = new LinkedHashMap<String, String>();
    live.catalogue().watchlists().forEach(list -> names.put(list.id(), list.name()));
    stored(live, table, column).forEach(id -> names.putIfAbsent(id, id));
    return names;
  }

  /**
   * Language codes with stored activity, busiest first and named in English; "unknown" is the
   * pipeline's bucket for posts without a language.
   */
  public static Map<String, String> languages(LiveAnalytics live) {
    String sql =
        "SELECT lang AS label FROM language_hour GROUP BY lang"
            + " ORDER BY sumMerge(new_post_count_state) DESC, lang ASC LIMIT "
            + STORED_LABEL_LIMIT;
    var names = new LinkedHashMap<String, String>();
    for (JsonNode row : live.clickHouse().query(sql, Map.of())) {
      String code = ClickHouseValues.text(row, "label");
      if (code.equals("unknown")) names.put(code, "Unknown");
      else if (code.matches("[a-z]{2,3}")) {
        String name = Locale.forLanguageTag(code).getDisplayLanguage(Locale.ENGLISH);
        names.put(code, name.isEmpty() || name.equals(code) ? code : name);
      }
    }
    return names;
  }

  private static java.util.List<String> stored(LiveAnalytics live, String table, String column) {
    String sql =
        "SELECT DISTINCT %s AS label FROM %s ORDER BY label LIMIT %d"
            .formatted(column, table, STORED_LABEL_LIMIT);
    return live.clickHouse().query(sql, Map.of()).stream()
        .map((JsonNode row) -> ClickHouseValues.text(row, "label"))
        .toList();
  }
}
