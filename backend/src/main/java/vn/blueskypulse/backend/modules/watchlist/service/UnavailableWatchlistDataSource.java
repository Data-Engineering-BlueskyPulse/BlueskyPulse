package vn.blueskypulse.backend.modules.watchlist.service;

import java.util.List;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.watchlist.dto.WatchlistAnalyticsDtos.*;

public final class UnavailableWatchlistDataSource implements WatchlistDataSource {
  public Descriptor describe() {
    return new Descriptor(false, null, null, null);
  }

  public List<Watchlist> catalogue() {
    throw unavailable();
  }

  public Series series(WatchlistQuery query) {
    throw unavailable();
  }

  public Evidence evidence(WatchlistQuery query) {
    throw unavailable();
  }

  private ApiException unavailable() {
    return new ApiException(
        409, "SOURCE_NOT_CONNECTED", "The shared watchlist analytics source is not connected.");
  }
}
