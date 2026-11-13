package vn.blueskypulse.backend.modules.collector;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import org.springframework.stereotype.Component;

/**
 * Mirrors {@code bluesky_collector.jobs.params.validate_params} so CLI and UI share one rule set.
 */
@Component
public class CollectorJobParamsValidator {
  private static final Set<String> VALID_KINDS =
      Set.of("commit", "identity", "account", "sync");
  private static final Set<String> VALID_OPERATIONS = Set.of("create", "update", "delete");
  private static final int MAX_COLLECTIONS = 100;
  private static final int MAX_DIDS = 10_000;

  public void validate(Map<String, Object> params) {
    List<String> kinds = stringList(params.get("kinds"));
    List<String> operations = stringList(params.get("operations"));
    List<String> collections = stringList(params.get("collections"));
    List<String> dids = stringList(params.get("dids"));

    List<String> badKinds = new ArrayList<>();
    for (String kind : kinds) {
      if (!VALID_KINDS.contains(kind)) badKinds.add(kind);
    }
    badKinds.sort(String::compareTo);
    if (!badKinds.isEmpty()) {
      throw new IllegalArgumentException(
          "Unknown kinds " + badKinds + "; expected any of " + new TreeSet<>(VALID_KINDS));
    }

    List<String> badOps = new ArrayList<>();
    for (String op : operations) {
      if (!VALID_OPERATIONS.contains(op)) badOps.add(op);
    }
    badOps.sort(String::compareTo);
    if (!badOps.isEmpty()) {
      throw new IllegalArgumentException(
          "Unknown operations " + badOps + "; expected any of " + new TreeSet<>(VALID_OPERATIONS));
    }

    boolean commitIncluded = kinds.isEmpty() || kinds.contains("commit");
    if (!operations.isEmpty() && !commitIncluded) {
      throw new IllegalArgumentException(
          "operations only applies to commit events; add 'commit' to kinds");
    }
    if (!collections.isEmpty() && !commitIncluded) {
      throw new IllegalArgumentException(
          "collections only applies to commit events; add 'commit' to kinds");
    }

    if (collections.size() > MAX_COLLECTIONS) {
      throw new IllegalArgumentException("At most " + MAX_COLLECTIONS + " collections are allowed");
    }
    if (dids.size() > MAX_DIDS) {
      throw new IllegalArgumentException("At most " + MAX_DIDS + " DIDs are allowed");
    }

    Long afterSeq = longValue(params.get("after_seq"));
    Long beforeSeq = longValue(params.get("before_seq"));
    if (afterSeq != null && beforeSeq != null && afterSeq >= beforeSeq) {
      throw new IllegalArgumentException("after_seq must be lower than before_seq");
    }
  }

  private static List<String> stringList(Object value) {
    if (value == null) return List.of();
    if (value instanceof List<?> list) {
      List<String> out = new ArrayList<>();
      for (Object item : list) {
        if (item != null) out.add(String.valueOf(item));
      }
      return out;
    }
    return List.of();
  }

  private static Long longValue(Object value) {
    if (value == null) return null;
    if (value instanceof Number number) return number.longValue();
    return Long.parseLong(String.valueOf(value));
  }
}
