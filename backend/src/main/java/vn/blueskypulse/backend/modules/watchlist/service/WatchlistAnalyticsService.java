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

  public WatchlistAnalyticsService(
      AnalyticsSettings settings, WorkspaceAccess access, ObjectMapper mapper, LiveAnalytics live) {
    this.settings = settings;
    this.access = access;
    source =
        settings.source(
            () -> new FixtureWatchlistDataSource(mapper),
            () -> new ClickHouseWatchlistDataSource(live));
  }

  public SourceDescriptor describe() {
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
            descriptor.bounds());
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
    return settings.meta(workspace, describe(), window, "post_mention");
  }
}
