package vn.blueskypulse.backend.modules.br1.service;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;

class Br1FixtureTest {
  final FixtureBr1DataSource source =
      new FixtureBr1DataSource(new ObjectMapper().findAndRegisterModules());

  Br1Query query(String kind, String from, String to, String bucket) {
    return new Br1Query(
        kind,
        Instant.parse(from),
        Instant.parse(to),
        bucket,
        "Asia/Ho_Chi_Minh",
        List.of(),
        10,
        null,
        0,
        20);
  }

  Br1Query full(String kind) {
    return query(kind, "2026-11-01T00:00:00Z", "2026-11-02T00:00:00Z", "hour");
  }

  @Test
  void ac05_topAndSeriesMatchIndependentOracle() {
    var q = full("topic");
    var series = source.series(q, List.of("tech", "news", "quiet"));
    assertThat(series).extracting(s -> s.total()).containsExactly(5L, 3L, 0L);
    assertThat(source.top(q, 10)).extracting(s -> s.count()).containsExactly(5L, 3L, 0L);
    assertThat(series.get(0).buckets().stream().mapToLong(b -> b.count()).sum()).isEqualTo(5);
  }

  @Test
  void ac06_trackingGapsAreNullAndPartial() {
    var s = source.series(full("hashtag"), List.of("alpha", "beta", "untracked"));
    assertThat(s).extracting(v -> v.total()).containsExactly(4L, 4L, null);
    var beta = s.get(1);
    assertThat(beta.buckets().get(0).status()).isEqualTo("partial");
    assertThat(beta.buckets().get(0).count()).isEqualTo(1);
    assertThat(beta.buckets().get(1).count()).isEqualTo(1);
    assertThat(beta.buckets().get(2).count()).isNull();
    assertThat(beta.buckets().get(4).count()).isZero();
    assertThat(source.top(full("hashtag"), 10))
        .extracting(v -> v.label_id())
        .containsExactly("alpha", "beta");
  }

  @Test
  void ac04_clippedWindowDoesNotCountWholeHour() {
    var q = query("topic", "2026-11-01T00:15:00Z", "2026-11-01T01:15:00Z", "hour");
    var s = source.series(q, List.of("tech", "news"));
    assertThat(s).extracting(v -> v.total()).containsExactly(2L, 2L);
    assertThat(s.get(0).buckets()).allMatch(b -> b.clipped());
  }

  @Test
  void ac07_evidenceUsesStoredLabelsAndMicroseconds() {
    var e = source.evidence(full("hashtag"), "beta", 0, 20);
    assertThat(e.total()).isEqualTo(4);
    assertThat(e.items())
        .noneMatch(
            p ->
                p.record_uri().endsWith("p2")
                    || p.record_uri().endsWith("p5")
                    || p.record_uri().endsWith("p8"));
    assertThat(e.items().get(0).event_time())
        .isEqualTo(Instant.parse("2026-11-01T23:59:59.999999Z"));
    assertThat(source.evidence(full("hashtag"), "beta", 4, 20).items()).isEmpty();
    var empty = query("topic", "2026-11-01T02:00:00Z", "2026-11-01T03:00:00Z", "hour");
    assertThat(source.evidence(empty, "tech", 0, 20).items()).isEmpty();
  }

  @Test
  void ac04_minuteAndHourTotalsAgree() {
    var q = query("topic", "2026-11-01T00:00:00Z", "2026-11-02T00:00:00Z", "minute");
    assertThat(source.series(q, List.of("tech")).get(0).total()).isEqualTo(5);
  }
}
