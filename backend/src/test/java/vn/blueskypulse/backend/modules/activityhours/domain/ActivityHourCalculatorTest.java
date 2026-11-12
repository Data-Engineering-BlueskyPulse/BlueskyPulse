package vn.blueskypulse.backend.modules.activityhours.domain;

import static org.assertj.core.api.Assertions.*;

import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import vn.blueskypulse.backend.modules.activityhours.domain.ActivityHourSnapshot.*;
import vn.blueskypulse.backend.modules.activityhours.dto.ActivityHourDtos.Scope;
import vn.blueskypulse.backend.modules.activityhours.service.ActivityHourQuery;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsWindow;

class ActivityHourCalculatorTest {
  @Test
  void fullTrackingUnionIsRequiredWithoutProratingHourCounts() {
    var from = Instant.parse("2026-10-05T10:00:00Z");
    assertThat(
            ActivityHourSnapshot.tracking(
                List.of(new Interval(from.plusSeconds(1800), from.plusSeconds(7200))), from))
        .isEqualTo("partial");
    assertThat(
            ActivityHourSnapshot.tracking(
                List.of(new Interval(from, from.plusSeconds(1800))), from))
        .isEqualTo("partial");
    assertThat(
            ActivityHourSnapshot.tracking(
                List.of(
                    new Interval(from, from.plusSeconds(1200)),
                    new Interval(from.plusSeconds(2400), from.plusSeconds(3600))),
                from))
        .isEqualTo("partial");
    assertThat(
            ActivityHourSnapshot.tracking(
                List.of(
                    new Interval(from, from.plusSeconds(1800)),
                    new Interval(from.plusSeconds(1800), from.plusSeconds(3600))),
                from))
        .isEqualTo("complete");
    assertThat(ActivityHourSnapshot.tracking(List.of(), from)).isEqualTo("outside_tracking");
  }

  ActivityHourQuery query(String from, String to) {
    return new ActivityHourQuery(
        new AnalyticsWindow(Instant.parse(from), Instant.parse(to), "hour", "America/New_York"),
        new Scope("all", null),
        "new_post_count",
        10,
        0,
        0);
  }

  ActivityHourSnapshot zeroGrid(ActivityHourQuery q) {
    var hours = new ArrayList<Hour>();
    for (var t = q.window().from(); t.isBefore(q.window().to()); t = t.plusSeconds(3600))
      hours.add(new Hour(t, 0, 0, "complete", null));
    return new ActivityHourSnapshot(q.scope(), hours);
  }

  @Test
  void dstRepeatedLocalHourKeepsDistinctUtcKeysAndSpringHasNoFakeHour() {
    var calculator = new ActivityHourCalculator();
    var q = query("2026-10-26T00:00:00Z", "2026-11-02T00:00:00Z");
    var repeated = calculator.occurrences(zeroGrid(q), q, 7, 1);
    assertThat(repeated.items()).hasSize(2);
    assertThat(repeated.items())
        .extracting(row -> row.utc_offset())
        .containsExactly("-04:00", "-05:00");
    var spring = query("2026-03-02T00:00:00Z", "2026-03-09T00:00:00Z");
    var absent = calculator.occurrences(zeroGrid(spring), spring, 7, 2);
    assertThat(absent.items()).isEmpty();
    assertThat(absent.cell().status()).isEqualTo("unobserved");
    assertThat(absent.cell().totals().new_post_count()).isNull();
  }

  @Test
  void ranksBeforeRoundingAndGuardsAggregateOverflow() {
    var q = query("2026-10-19T00:00:00Z", "2026-11-02T00:00:00Z");
    var rows = new ArrayList<>(zeroGrid(q).hours());
    rows.set(0, new Hour(rows.getFirst().from(), ActivityHourCalculator.SAFE, 0, "complete", null));
    rows.set(168, new Hour(rows.get(168).from(), 1, 0, "complete", null));
    assertThatThrownBy(
            () ->
                new ActivityHourCalculator().heatmap(new ActivityHourSnapshot(q.scope(), rows), q))
        .isInstanceOf(ActivityHourCalculator.NumericRangeException.class);
    // Near maximum safe integer sums collapse to the same double, but exact fractions differ.
    rows.set(
        0, new Hour(rows.getFirst().from(), ActivityHourCalculator.SAFE - 1, 0, "complete", null));
    rows.set(168, new Hour(rows.get(168).from(), 0, 0, "complete", null));
    rows.set(1, new Hour(rows.get(1).from(), ActivityHourCalculator.SAFE, 0, "complete", null));
    var rank =
        new ActivityHourCalculator().heatmap(new ActivityHourSnapshot(q.scope(), rows), q).top();
    assertThat(rank.getFirst().hour()).isEqualTo(21); // UTC Monday01 is local Sunday21.
  }
}
