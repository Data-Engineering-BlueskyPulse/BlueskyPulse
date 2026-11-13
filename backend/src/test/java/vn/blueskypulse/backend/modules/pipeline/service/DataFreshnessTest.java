package vn.blueskypulse.backend.modules.pipeline.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.analytics.clickhouse.ClickHouseClient;
import vn.blueskypulse.backend.modules.analytics.clickhouse.ClickHouseSettings;
import vn.blueskypulse.backend.modules.analytics.clickhouse.ScriptedClickHouse;
import vn.blueskypulse.backend.modules.pipeline.service.DataFreshness.Availability;

class DataFreshnessTest {
  static final Instant NOW = Instant.parse("2026-11-11T12:00:00Z");

  static ClickHouseSettings configured(String url) {
    return new ClickHouseSettings(
        url, "bluesky", "", "", java.time.Duration.ofSeconds(3), java.time.Duration.ofSeconds(15));
  }

  static DataFreshness over(ClickHouseClient client, String url) {
    return new DataFreshness(client, configured(url), Clock.fixed(NOW, ZoneOffset.UTC));
  }

  @Test
  void dataRunsThroughTheEndOfTheNewestStoredMinute() {
    var clickHouse =
        new ScriptedClickHouse()
            .answer("max(bucket_time)", "{'last':'2026-11-11 11:57:30','stored':'12'}");

    var reading = over(clickHouse, "http://clickhouse:8123").current();

    assertThat(reading.availability()).isEqualTo(Availability.KNOWN);
    assertThat(reading.through()).isEqualTo(Instant.parse("2026-11-11T11:58:00Z"));
  }

  @Test
  void anEmptyStoreHasNoTimestamp() {
    var clickHouse =
        new ScriptedClickHouse()
            .answer("max(bucket_time)", "{'last':'1970-01-01 00:00:00','stored':'0'}")
            .answer("post_changes", "{'last':'1970-01-01 00:00:00','stored':'0'}");

    var reading = over(clickHouse, "http://clickhouse:8123").current();

    assertThat(reading.availability()).isEqualTo(Availability.EMPTY);
    assertThat(reading.through()).isNull();
  }

  @Test
  void postsAreUsedWhenRollupsAreEmpty() {
    var clickHouse =
        new ScriptedClickHouse()
            .answer("max(bucket_time)", "{'last':'1970-01-01 00:00:00','stored':'0'}")
            .answer(
                "post_changes",
                "{'last':'2026-11-11 11:57:30','stored':'42'}");

    var reading = over(clickHouse, "http://clickhouse:8123").current();

    assertThat(reading.availability()).isEqualTo(Availability.KNOWN);
    assertThat(reading.through()).isEqualTo(Instant.parse("2026-11-11T11:58:00Z"));
  }

  @Test
  void aBlankUrlIsNotConnectedAndNeverAsksClickHouse() {
    var clickHouse = new ScriptedClickHouse();

    assertThat(over(clickHouse, " ").current().availability())
        .isEqualTo(Availability.NOT_CONNECTED);
    assertThat(clickHouse.asked).isEmpty();
  }

  @Test
  void aFailingStoreIsUnavailableAndTheAnswerIsReusedBriefly() {
    int[] calls = {0};
    ClickHouseClient failing =
        (sql, parameters) -> {
          calls[0]++;
          throw new ApiException(503, "SOURCE_UNAVAILABLE", "down");
        };
    var freshness = over(failing, "http://clickhouse:8123");

    assertThat(freshness.current().availability()).isEqualTo(Availability.UNAVAILABLE);
    freshness.current();
    assertThat(calls[0]).isEqualTo(1);
  }
}
