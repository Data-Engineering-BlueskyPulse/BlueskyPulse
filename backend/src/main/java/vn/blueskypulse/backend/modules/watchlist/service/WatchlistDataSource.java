package vn.blueskypulse.backend.modules.watchlist.service;

import java.util.List;
import vn.blueskypulse.backend.modules.analytics.dto.SourceDescriptor;
import vn.blueskypulse.backend.modules.watchlist.dto.WatchlistAnalyticsDtos.*;

public interface WatchlistDataSource {
  SourceDescriptor describe();

  List<Watchlist> catalogue();

  Series series(WatchlistQuery query);

  Evidence evidence(WatchlistQuery query);
}
