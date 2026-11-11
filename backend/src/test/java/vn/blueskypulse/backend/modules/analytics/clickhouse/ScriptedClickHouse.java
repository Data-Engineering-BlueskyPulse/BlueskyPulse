package vn.blueskypulse.backend.modules.analytics.clickhouse;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.mockito.Mockito;
import vn.blueskypulse.backend.modules.catalogue.dto.CatalogueDtos.*;
import vn.blueskypulse.backend.modules.catalogue.repository.CatalogueRepository;

/**
 * A ClickHouse stand-in for source tests: answers a statement with the rows registered for the
 * first matching fragment and records what was asked.
 */
public final class ScriptedClickHouse implements ClickHouseClient {
  public record Asked(String sql, Map<String, String> parameters) {}

  private static final ObjectMapper MAPPER = new ObjectMapper();
  private final Map<String, List<JsonNode>> answers = new LinkedHashMap<>();
  public final List<Asked> asked = new ArrayList<>();

  /** Registers the JSON rows returned for statements containing {@code fragment}. */
  public ScriptedClickHouse answer(String fragment, String... jsonRows) {
    var rows = new ArrayList<JsonNode>();
    for (String row : jsonRows) {
      try {
        rows.add(MAPPER.readTree(row.replace('\'', '"')));
      } catch (java.io.IOException invalid) {
        throw new IllegalArgumentException(invalid);
      }
    }
    answers.put(fragment, rows);
    return this;
  }

  @Override
  public List<JsonNode> query(String sql, Map<String, String> parameters) {
    asked.add(new Asked(sql, Map.copyOf(parameters)));
    for (var answer : answers.entrySet())
      if (sql.contains(answer.getKey())) return answer.getValue();
    return List.of();
  }

  /** The last statement containing {@code fragment}. */
  public Asked lastAsked(String fragment) {
    for (int index = asked.size() - 1; index >= 0; index--)
      if (asked.get(index).sql().contains(fragment)) return asked.get(index);
    throw new AssertionError("No statement contains: " + fragment);
  }

  /** A live bundle over this stand-in, a small fixed catalogue and a fixed clock. */
  public LiveAnalytics live(Instant now) {
    var catalogue = Mockito.mock(CatalogueRepository.class);
    Mockito.when(catalogue.topics())
        .thenReturn(List.of(new Topic("ai", "AI", List.of("ai"), List.of(), true, Instant.EPOCH)));
    Mockito.when(catalogue.hashtags()).thenReturn(List.of(new TrackedHashtag("spark", true)));
    Mockito.when(catalogue.watchlists())
        .thenReturn(
            List.of(new Watchlist("brand", "Brand", List.of("pulse"), true, Instant.EPOCH)));
    return new LiveAnalytics(this, catalogue, Clock.fixed(now, ZoneOffset.UTC));
  }
}
