package vn.blueskypulse.backend.modules.analytics.clickhouse;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Duration;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/**
 * Opt-in check against a real ClickHouse. The name keeps it out of the default suite, which must
 * run without skips; start it with {@code -Dtest=ClickHouseLiveCheck} and APP_CLICKHOUSE_TESTS=1.
 */
@EnabledIfEnvironmentVariable(named = "APP_CLICKHOUSE_TESTS", matches = "1")
class ClickHouseLiveCheck {
  @Test
  void bindsATypedParameterAndSeesTheAnalyticsTables() {
    var client =
        new HttpClickHouseClient(
            new ClickHouseSettings(
                System.getenv("APP_CLICKHOUSE_URL"),
                System.getenv().getOrDefault("APP_CLICKHOUSE_DB", "bluesky"),
                System.getenv("APP_CLICKHOUSE_USER"),
                System.getenv("APP_CLICKHOUSE_PASSWORD"),
                Duration.ofSeconds(3),
                Duration.ofSeconds(15)),
            new ObjectMapper());

    var rows =
        client.query(
            "SELECT {answer:UInt8} AS answer, count() AS tables FROM system.tables"
                + " WHERE database = currentDatabase() AND name = {table:String}",
            Map.of("answer", "42", "table", "post_changes"));

    assertThat(rows).hasSize(1);
    assertThat(rows.get(0).get("answer").asInt()).isEqualTo(42);
    assertThat(rows.get(0).get("tables").asLong()).isEqualTo(1);
  }
}
