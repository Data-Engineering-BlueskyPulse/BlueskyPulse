package vn.blueskypulse.backend.modules.watchlist.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.util.MultiValueMap;
import vn.blueskypulse.backend.modules.analytics.clickhouse.LiveAnalytics;
import vn.blueskypulse.backend.modules.analytics.dto.*;
import vn.blueskypulse.backend.modules.analytics.service.AnalyticsSettings;
import vn.blueskypulse.backend.modules.permission.dto.MembershipDto;
import vn.blueskypulse.backend.modules.permission.service.*;
import vn.blueskypulse.backend.modules.watchlist.dto.WatchlistAnalyticsDtos.*;

@Service
public class WatchlistAnalyticsService {
  private final WatchlistDataSource source;
  private final AnalyticsSettings settings;
  private final WorkspaceAccess access;
  private final Clock clock;

  public WatchlistAnalyticsService(
      AnalyticsSettings settings,
      WorkspaceAccess access,
      ObjectMapper mapper,
      Clock clock,
      LiveAnalytics live) {
    this.settings = settings;
    this.access = access;
    this.clock = clock;
    source =
        settings.source(
            () -> new FixtureWatchlistDataSource(mapper),
            () -> new ClickHouseWatchlistDataSource(live),
            UnavailableWatchlistDataSource::new);
  }

  public Descriptor describe() {
    return source.describe();
  }

  private MembershipDto authorize(UUID user) {
    var membership = access.require(user, Permission.ANALYTICS_READ);
    return access.require(user, membership.id(), Permission.WATCHLISTS_READ);
  }

  public AnalyticsEnvelope<Source> metadata(UUID user, MultiValueMap<String, String> parameters) {
    var membership = authorize(user);
    WatchlistQuery.validateNames(parameters, Set.of());
    var descriptor = describe();
    var defaults =
        descriptor.available()
            ? new AnalyticsWindow(
                descriptor.to().minus(Duration.ofHours(24)),
                descriptor.to(),
                "hour",
                "Asia/Ho_Chi_Minh")
            : null;
    var data =
        new Source(
            descriptor.available(),
            descriptor.available() ? null : "SOURCE_NOT_CONNECTED",
            new Capabilities(
                descriptor.available(),
                descriptor.available()
                    && membership
                        .effective_permissions()
                        .contains(Permission.EVIDENCE_READ.code())),
            defaults,
            descriptor.available() ? new Bounds(descriptor.from(), descriptor.to()) : null);
    return new AnalyticsEnvelope<>(data, meta(membership.id(), null));
  }

  public AnalyticsEnvelope<Map<String, List<Watchlist>>> catalogue(
      UUID user, MultiValueMap<String, String> parameters) {
    var membership = authorize(user);
    WatchlistQuery.validateNames(parameters, Set.of());
    return new AnalyticsEnvelope<>(
        Map.of("items", source.catalogue()), meta(membership.id(), null));
  }

  public AnalyticsEnvelope<Series> series(
      UUID user, String id, MultiValueMap<String, String> parameters) {
    var membership = authorize(user);
    var query = WatchlistQuery.series(id, parameters);
    return new AnalyticsEnvelope<>(source.series(query), meta(membership.id(), query.window()));
  }

  public AnalyticsEnvelope<Evidence> evidence(
      UUID user, String id, MultiValueMap<String, String> parameters) {
    var membership = authorize(user);
    access.require(user, membership.id(), Permission.EVIDENCE_READ);
    var query = WatchlistQuery.evidence(id, parameters);
    return new AnalyticsEnvelope<>(source.evidence(query), meta(membership.id(), query.window()));
  }

  private AnalyticsMeta meta(UUID workspace, AnalyticsWindow window) {
    return new AnalyticsMeta(
        workspace,
        settings.mode(),
        describe().fixture_id(),
        window == null
            ? null
            : new AnalyticsMeta.Window(
                window.from(), window.to(), window.timezone(), window.bucket()),
        "post_mention",
        clock.instant(),
        new AnalyticsMeta.Coverage(settings.coverageOf(describe().available()), List.of()),
        null,
        null,
        null,
        null);
  }
}
