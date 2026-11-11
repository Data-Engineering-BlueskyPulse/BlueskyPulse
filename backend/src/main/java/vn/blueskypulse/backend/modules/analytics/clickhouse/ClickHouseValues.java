package vn.blueskypulse.backend.modules.analytics.clickhouse;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.stream.Collectors;

/** Text forms ClickHouse expects for parameters and returns in rows; all times are UTC. */
public final class ClickHouseValues {
  private static final DateTimeFormatter DATE_TIME =
      DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

  private ClickHouseValues() {}

  /** Value of a {@code DateTime('UTC')} parameter. */
  public static String dateTime(Instant instant) {
    return DATE_TIME.format(instant.atOffset(ZoneOffset.UTC));
  }

  /** Value of an {@code Array(String)} parameter. */
  public static String array(Collection<String> values) {
    return values.stream()
        .map(value -> "'" + value.replace("\\", "\\\\").replace("'", "\\'") + "'")
        .collect(Collectors.joining(",", "[", "]"));
  }

  /** Reads a DateTime or DateTime64 column. */
  public static Instant instant(JsonNode row, String column) {
    return LocalDateTime.parse(row.get(column).asText().replace(' ', 'T'))
        .toInstant(ZoneOffset.UTC);
  }

  /** Reads an integer column; ClickHouse may quote 64-bit integers. */
  public static long number(JsonNode row, String column) {
    return row.get(column).asLong();
  }

  /** Reads a nullable String column. */
  public static String text(JsonNode row, String column) {
    JsonNode value = row.get(column);
    return value == null || value.isNull() ? null : value.asText();
  }

  public static List<String> texts(JsonNode row, String column) {
    var values = new ArrayList<String>();
    row.get(column).forEach(value -> values.add(value.asText()));
    return List.copyOf(values);
  }
}
