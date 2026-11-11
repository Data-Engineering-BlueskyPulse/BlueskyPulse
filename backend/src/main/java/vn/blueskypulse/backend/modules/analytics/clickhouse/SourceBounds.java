package vn.blueskypulse.backend.modules.analytics.clickhouse;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.analytics.dto.SourceDescriptor;

/**
 * First and last stored time of a source, kept for a short while because every analytics response
 * describes its source. Empty when ClickHouse cannot be reached.
 */
public final class SourceBounds {
  public record Range(Instant from, Instant to) {}

  private record Reading(Optional<Range> range, Instant readAt) {}

  private static final Duration FRESH_FOR = Duration.ofSeconds(30);

  private final ClickHouseClient client;
  private final Clock clock;
  private final String sql;
  private volatile Reading latest;

  /** {@code tables} and {@code timeColumn} are constants of the calling adapter, never input. */
  public SourceBounds(
      ClickHouseClient client, Clock clock, String timeColumn, List<String> tables) {
    this.client = client;
    this.clock = clock;
    this.sql =
        "SELECT min(stored_time) AS first, max(stored_time) AS last, count() AS stored FROM ("
            + tables.stream()
                .map(table -> "SELECT " + timeColumn + " AS stored_time FROM " + table)
                .collect(Collectors.joining(" UNION ALL "))
            + ")";
  }

  /** A live source: available with its stored range, or unavailable when unreachable. */
  public SourceDescriptor describe() {
    return current()
        .map(range -> new SourceDescriptor(true, null, range.from(), range.to()))
        .orElseGet(SourceDescriptor::unavailable);
  }

  public Optional<Range> current() {
    Reading reading = latest;
    Instant now = clock.instant();
    if (reading == null || reading.readAt().plus(FRESH_FOR).isBefore(now)) {
      reading = new Reading(read(now), now);
      latest = reading;
    }
    return reading.range();
  }

  private Optional<Range> read(Instant now) {
    try {
      var row = client.query(sql, Map.of()).get(0);
      if (ClickHouseValues.number(row, "stored") == 0) {
        Instant thisHour = now.truncatedTo(ChronoUnit.HOURS);
        return Optional.of(new Range(thisHour, thisHour));
      }
      return Optional.of(
          new Range(
              ClickHouseValues.instant(row, "first").truncatedTo(ChronoUnit.MINUTES),
              ClickHouseValues.instant(row, "last")
                  .truncatedTo(ChronoUnit.MINUTES)
                  .plus(1, ChronoUnit.MINUTES)));
    } catch (ApiException unavailable) {
      return Optional.empty();
    }
  }
}
