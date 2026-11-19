package vn.blueskypulse.backend.modules.pipeline.service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import org.springframework.stereotype.Component;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.analytics.clickhouse.ClickHouseClient;
import vn.blueskypulse.backend.modules.analytics.clickhouse.ClickHouseSettings;
import vn.blueskypulse.backend.modules.analytics.clickhouse.ClickHouseValues;

/** The end of the newest stored minute, read from the BR1 rollups and kept for a few seconds. */
@Component
public class DataFreshness {
  public enum Availability {
    NOT_CONNECTED,
    UNAVAILABLE,
    EMPTY,
    KNOWN
  }

  public record Reading(Availability availability, Instant through) {}

  private record Cached(Reading reading, Instant readAt) {}

  private static final Duration FRESH_FOR = Duration.ofSeconds(10);
  private static final String ROLLUP_SQL =
      "SELECT max(bucket_time) AS last, count() AS stored FROM ("
          + "SELECT bucket_time FROM topic_minute UNION ALL SELECT bucket_time FROM tag_minute)";

  /** BR1 rollups stay empty until tracked hashtags/topics exist; posts are the fallback signal. */
  private static final String POST_SQL =
      "SELECT max(event_time) AS last, count() AS stored FROM post_changes"
          + " WHERE operation = 'create'";

  private final ClickHouseClient client;
  private final ClickHouseSettings settings;
  private final Clock clock;
  private volatile Cached cached;

  public DataFreshness(ClickHouseClient client, ClickHouseSettings settings, Clock clock) {
    this.client = client;
    this.settings = settings;
    this.clock = clock;
  }

  /** Synchronized so that a burst of viewers after expiry asks ClickHouse once. */
  public synchronized Reading current() {
    if (!settings.isConfigured()) return new Reading(Availability.NOT_CONNECTED, null);
    Cached held = cached;
    Instant now = clock.instant();
    if (held == null || held.readAt().plus(FRESH_FOR).isBefore(now)) {
      held = new Cached(read(), now);
      cached = held;
    }
    return held.reading();
  }

  private Reading read() {
    try {
      var rollup = client.query(ROLLUP_SQL, Map.of()).get(0);
      long stored = storedCount(rollup);
      Instant last = stored == 0 ? null : ClickHouseValues.instant(rollup, "last");
      if (stored == 0) {
        var posts = client.query(POST_SQL, Map.of()).get(0);
        stored = storedCount(posts);
        if (stored > 0) {
          last = ClickHouseValues.instant(posts, "last");
        }
      }
      if (stored == 0) {
        return new Reading(Availability.EMPTY, null);
      }
      Instant through = last.truncatedTo(ChronoUnit.MINUTES).plus(1, ChronoUnit.MINUTES);
      return new Reading(Availability.KNOWN, through);
    } catch (ApiException unavailable) {
      return new Reading(Availability.UNAVAILABLE, null);
    }
  }

  private static long storedCount(com.fasterxml.jackson.databind.JsonNode row) {
    return ClickHouseValues.number(row, "stored");
  }
}
