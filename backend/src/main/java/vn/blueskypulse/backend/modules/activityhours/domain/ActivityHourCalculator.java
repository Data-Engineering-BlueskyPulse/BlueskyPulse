package vn.blueskypulse.backend.modules.activityhours.domain;

import java.math.*;
import java.time.*;
import java.util.*;
import vn.blueskypulse.backend.modules.activityhours.dto.ActivityHourDtos.*;
import vn.blueskypulse.backend.modules.activityhours.service.ActivityHourQuery;

public final class ActivityHourCalculator {
  public static final long SAFE = 9007199254740991L;

  public static final class NumericRangeException extends RuntimeException {
    public NumericRangeException() {
      super("Activity counts exceed the supported numeric range.");
    }
  }

  private static final long HOUR_SECONDS = 3600;
  private static final int CELL_COUNT = 168;
  private static final int MIN_COVERED_HOURS = 168;

  public Heatmap heatmap(ActivityHourSnapshot snapshot, ActivityHourQuery query) {
    validateGrid(snapshot, query);
    var coverage = summarizeCoverage(snapshot);
    boolean canRank = coverage.covered_hours() >= MIN_COVERED_HOURS;
    var cells = aggregateCells(snapshot, query, canRank);
    var top =
        canRank
            ? cells.stream()
                .filter(cell -> cell.covered_occurrences() > 0)
                .sorted((left, right) -> compare(left, right, query.metric()))
                .limit(query.topN())
                .toList()
            : List.<Cell>of();
    String reason =
        canRank
            ? null
            : coverage.unknown_hours() == coverage.requested_hours()
                ? "COVERAGE_UNKNOWN"
                : "INSUFFICIENT_COVERAGE";
    return new Heatmap(
        query.scope(), query.metric(), query.topN(), canRank, reason, coverage, cells, top);
  }

  private CoverageSummary summarizeCoverage(ActivityHourSnapshot snapshot) {
    int complete = 0, partial = 0, unknown = 0, outsideTracking = 0;
    for (var hour : snapshot.hours()) {
      switch (hour.status()) {
        case "complete" -> complete++;
        case "partial" -> partial++;
        case "unknown" -> unknown++;
        case "outside_tracking" -> outsideTracking++;
        default -> throw new IllegalStateException("Invalid hourly coverage.");
      }
    }
    return new CoverageSummary(
        complete, partial, unknown, outsideTracking, snapshot.hours().size());
  }

  private List<Cell> aggregateCells(
      ActivityHourSnapshot snapshot, ActivityHourQuery query, boolean canRank) {
    var observations = new ArrayList<CellObservation>();
    for (int index = 0; index < CELL_COUNT; index++) observations.add(new CellObservation());
    var zone = ZoneId.of(query.window().timezone());
    for (var hour : snapshot.hours()) {
      var local = hour.from().atZone(zone);
      observations.get((local.getDayOfWeek().getValue() - 1) * 24 + local.getHour()).include(hour);
    }
    var cells = new ArrayList<Cell>();
    for (int index = 0; index < CELL_COUNT; index++)
      cells.add(observations.get(index).toCell(index, canRank));
    return List.copyOf(cells);
  }

  private static final class CellObservation {
    private int coveredOccurrences;
    private int excludedOccurrences;
    private long newPosts;
    private long interactions;

    void include(ActivityHourSnapshot.Hour hour) {
      if (!hour.status().equals("complete")) {
        excludedOccurrences++;
        return;
      }
      coveredOccurrences++;
      newPosts = add(newPosts, hour.posts());
      interactions = add(interactions, hour.interactions());
    }

    Cell toCell(int index, boolean canRank) {
      boolean hasCompleteObservations = coveredOccurrences > 0;
      String status =
          hasCompleteObservations
              ? (excludedOccurrences > 0 ? "partial" : "complete")
              : (excludedOccurrences > 0 ? "unknown" : "unobserved");
      return new Cell(
          index / 24 + 1,
          index % 24,
          coveredOccurrences,
          excludedOccurrences,
          status,
          new Counts(
              hasCompleteObservations ? newPosts : null,
              hasCompleteObservations ? interactions : null),
          canRank ? average(newPosts, coveredOccurrences) : null,
          canRank ? average(interactions, coveredOccurrences) : null);
    }
  }

  public Occurrences occurrences(
      ActivityHourSnapshot snapshot, ActivityHourQuery query, int weekday, int hour) {
    var result = heatmap(snapshot, query);
    var zone = ZoneId.of(query.window().timezone());
    var items =
        snapshot.hours().stream()
            .filter(
                row -> {
                  var local = row.from().atZone(zone);
                  return local.getDayOfWeek().getValue() == weekday && local.getHour() == hour;
                })
            .map(
                row -> {
                  var local = row.from().atZone(zone);
                  boolean complete = row.status().equals("complete");
                  return new Occurrence(
                      row.from(),
                      row.from().plusSeconds(HOUR_SECONDS),
                      local.toOffsetDateTime().toString(),
                      local.getOffset().toString(),
                      row.status(),
                      row.reason(),
                      complete ? row.posts() : null,
                      complete ? row.interactions() : null);
                })
            .toList();
    return new Occurrences(
        query.scope(),
        result.cells().get((weekday - 1) * 24 + hour),
        result.coverage(),
        result.ranking_available(),
        result.reason(),
        items);
  }

  public List<Gap> gaps(ActivityHourSnapshot snapshot) {
    var gaps = new ArrayList<Gap>();
    for (var row : snapshot.hours()) {
      if (row.status().equals("complete")) continue;
      var next =
          new Gap(row.from(), row.from().plusSeconds(HOUR_SECONDS), row.status(), row.reason());
      if (!gaps.isEmpty()) {
        var previous = gaps.getLast();
        if (previous.to().equals(next.from())
            && previous.status().equals(next.status())
            && Objects.equals(previous.reason(), next.reason())) {
          gaps.set(
              gaps.size() - 1, new Gap(previous.from(), next.to(), next.status(), next.reason()));
          continue;
        }
      }
      gaps.add(next);
    }
    return List.copyOf(gaps);
  }

  private void validateGrid(ActivityHourSnapshot snapshot, ActivityHourQuery query) {
    long size = Duration.between(query.window().from(), query.window().to()).toHours();
    if (!snapshot.scope().equals(query.scope()) || snapshot.hours().size() != size)
      throw new IllegalStateException("Source scope/window mismatch.");
    for (int i = 0; i < snapshot.hours().size(); i++)
      if (!snapshot
          .hours()
          .get(i)
          .from()
          .equals(query.window().from().plusSeconds(i * HOUR_SECONDS)))
        throw new IllegalStateException("Incomplete source hour grid.");
  }

  private static long add(long left, long right) {
    if (right < 0 || right > SAFE || left > SAFE - right) throw new NumericRangeException();
    return left + right;
  }

  private static BigDecimal average(long sum, int count) {
    return count == 0
        ? null
        : BigDecimal.valueOf(sum).divide(BigDecimal.valueOf(count), 6, RoundingMode.HALF_UP);
  }

  private static int compare(Cell left, Cell right, String metric) {
    long leftTotal =
        metric.equals("new_post_count")
            ? left.totals().new_post_count()
            : left.totals().interaction_count();
    long rightTotal =
        metric.equals("new_post_count")
            ? right.totals().new_post_count()
            : right.totals().interaction_count();
    int order =
        BigInteger.valueOf(rightTotal)
            .multiply(BigInteger.valueOf(left.covered_occurrences()))
            .compareTo(
                BigInteger.valueOf(leftTotal)
                    .multiply(BigInteger.valueOf(right.covered_occurrences())));
    if (order != 0) return order;
    return Integer.compare(
        (left.weekday() - 1) * 24 + left.hour(), (right.weekday() - 1) * 24 + right.hour());
  }
}
