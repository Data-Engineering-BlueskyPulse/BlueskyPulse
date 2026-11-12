package vn.blueskypulse.backend.modules.analytics.clickhouse;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;
import java.util.Map;

public interface ClickHouseClient {
  /**
   * Runs one SELECT and returns its rows. Values reach the query only through named parameters,
   * which bind to the {@code {name:Type}} placeholders of the SQL text.
   */
  List<JsonNode> query(String sql, Map<String, String> parameters);
}
