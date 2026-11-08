package vn.blueskypulse.backend.modules.watchlist.service;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.util.LinkedMultiValueMap;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsWindow;

class WatchlistFixtureTest {
  final FixtureWatchlistDataSource source =
      new FixtureWatchlistDataSource(new ObjectMapper().findAndRegisterModules());

  WatchlistQuery query(String id, String from, String to) {
    var parameters = new LinkedMultiValueMap<String, String>();
    parameters.add("from", "2026-11-01T" + from + ":00Z");
    parameters.add("to", "2026-11-01T" + to + ":00Z");
    parameters.add("bucket", "hour");
    return new WatchlistQuery(id, AnalyticsWindow.parse(parameters), 0, 20);
  }

  @Test
  void countsPostsOncePerWatchlistRatherThanPerKeywordAndIgnoresUpdates() {
    var query = query("ai", "00:00", "02:00");
    var series = source.series(query);
    assertThat(series.total()).isEqualTo(2);
    assertThat(series.buckets()).extracting(bucket -> bucket.count()).containsExactly(2L, 0L);
    var evidence = source.evidence(query);
    assertThat(evidence.total()).isEqualTo(series.total());
    assertThat(evidence.items()).hasSize(2);
    assertThat(evidence.items().get(1).matched_keywords())
        .containsExactly("ai", "machine learning");
    assertThat(evidence.items().get(1).event_time().toString())
        .isEqualTo("2026-11-01T00:10:00.123456Z");
  }

  @Test
  void keepsOverlapAcrossWatchlistsAndTrueEmptyResults() {
    assertThat(source.series(query("data", "00:00", "02:00")).total()).isEqualTo(2);
    var empty = query("quiet", "00:00", "02:00");
    assertThat(source.series(empty).total()).isZero();
    assertThat(source.evidence(empty).items()).isEmpty();
  }

  @Test
  void clipsBucketsAndUsesFrozenMatchesRatherThanRematchingText() {
    var clipped = query("ai", "00:30", "01:30");
    assertThat(source.series(clipped).total()).isEqualTo(1);
    assertThat(source.series(clipped).buckets()).allMatch(bucket -> bucket.clipped());
    assertThat(source.evidence(clipped).items().getFirst().text())
        .isEqualTo("A historical discussion without the current keyword.");
  }
}
