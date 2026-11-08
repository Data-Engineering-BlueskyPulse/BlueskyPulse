package vn.blueskypulse.backend.modules.watchlist.service;

import java.util.List;
import vn.blueskypulse.backend.modules.watchlist.dto.WatchlistAnalyticsDtos.*;

public interface WatchlistDataSource {
  Descriptor describe();

  List<Watchlist> catalogue();

  Series series(WatchlistQuery query);

  Evidence evidence(WatchlistQuery query);
}
