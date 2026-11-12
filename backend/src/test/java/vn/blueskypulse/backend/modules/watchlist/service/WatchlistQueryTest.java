package vn.blueskypulse.backend.modules.watchlist.service;

import static org.assertj.core.api.Assertions.*;

import org.junit.jupiter.api.Test;
import org.springframework.util.LinkedMultiValueMap;
import vn.blueskypulse.backend.common.exception.ApiException;

class WatchlistQueryTest {
  LinkedMultiValueMap<String, String> parameters() {
    var parameters = new LinkedMultiValueMap<String, String>();
    parameters.add("from", "2026-11-01T00:00:00Z");
    parameters.add("to", "2026-11-01T02:00:00Z");
    parameters.add("bucket", "hour");
    return parameters;
  }

  @Test
  void rejectsUnknownRepeatedAndUnsafeQueries() {
    var unknown = parameters();
    unknown.add("workspace_id", "other");
    assertThatThrownBy(() -> WatchlistQuery.series("ai", unknown)).isInstanceOf(ApiException.class);
    var repeated = parameters();
    repeated.add("bucket", "minute");
    assertThatThrownBy(() -> WatchlistQuery.series("ai", repeated))
        .isInstanceOf(ApiException.class);
    assertThatThrownBy(() -> WatchlistQuery.series("../ai", parameters()))
        .isInstanceOf(ApiException.class);
    var large = parameters();
    large.set("from", "2026-10-25T02:00:00Z");
    large.set("bucket", "minute");
    assertThatThrownBy(() -> WatchlistQuery.series("ai", large))
        .isInstanceOf(ApiException.class)
        .hasMessageContaining("hourly");
  }

  @Test
  void validatesEvidencePaginationAndStableDefaults() {
    assertThat(WatchlistQuery.evidence("ai", parameters()).limit()).isEqualTo(20);
    var invalid = parameters();
    invalid.add("offset", "-1");
    assertThatThrownBy(() -> WatchlistQuery.evidence("ai", invalid))
        .isInstanceOf(ApiException.class);
    invalid.set("offset", "0");
    invalid.add("limit", "21");
    assertThatThrownBy(() -> WatchlistQuery.evidence("ai", invalid))
        .isInstanceOf(ApiException.class);
  }
}
