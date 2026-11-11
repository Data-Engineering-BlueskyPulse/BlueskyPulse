package vn.blueskypulse.backend.modules.authors.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.*;
import java.util.*;
import java.util.function.Supplier;
import org.springframework.stereotype.Service;
import org.springframework.util.MultiValueMap;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.analytics.clickhouse.LiveAnalytics;
import vn.blueskypulse.backend.modules.analytics.dto.*;
import vn.blueskypulse.backend.modules.analytics.service.AnalyticsSettings;
import vn.blueskypulse.backend.modules.authors.domain.AuthorMetrics;
import vn.blueskypulse.backend.modules.authors.dto.AuthorAnalyticsDtos.*;
import vn.blueskypulse.backend.modules.permission.service.*;

@Service
public class AuthorAnalyticsService {
  private final AuthorDataSource source;
  private final AnalyticsSettings settings;
  private final WorkspaceAccess access;
  private final Clock clock;

  public AuthorAnalyticsService(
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
            () -> new FixtureAuthorDataSource(mapper),
            () -> new ClickHouseAuthorDataSource(live),
            UnavailableAuthorDataSource::new);
  }

  public Descriptor describe() {
    return source.describe();
  }

  public AnalyticsEnvelope<Source> metadata(UUID user, MultiValueMap<String, String> parameters) {
    var membership = access.require(user, Permission.ANALYTICS_READ);
    AuthorQuery.validateNames(parameters, Set.of());
    var descriptor = describe();
    boolean available = descriptor.available();
    var defaults =
        available
            ? new Defaults(
                defaultTopicId(),
                descriptor.to().minus(Duration.ofHours(24)),
                descriptor.to(),
                "Asia/Ho_Chi_Minh",
                "interaction_count",
                10)
            : null;
    return envelope(
        membership.id(),
        null,
        () ->
            new Source(
                available,
                available ? null : "SOURCE_NOT_CONNECTED",
                new Capabilities(available, available),
                defaults,
                available ? new Bounds(descriptor.from(), descriptor.to()) : null));
  }

  /** The demo topic, or the first live topic; null when no topic exists yet. */
  private String defaultTopicId() {
    if (settings.mode().equals("fixture")) return "tech";
    return source.catalogue().topics().stream().findFirst().map(Topic::id).orElse(null);
  }

  public AnalyticsEnvelope<Catalogue> catalogue(
      UUID user, MultiValueMap<String, String> parameters) {
    var membership = access.require(user, Permission.ANALYTICS_READ);
    AuthorQuery.validateNames(parameters, Set.of());
    return envelope(membership.id(), null, source::catalogue);
  }

  public AnalyticsEnvelope<Ranking> ranking(UUID user, MultiValueMap<String, String> parameters) {
    var membership = access.require(user, Permission.ANALYTICS_READ);
    var query = AuthorQuery.ranking(parameters);
    return envelope(membership.id(), query.window(), () -> source.ranking(query));
  }

  public AnalyticsEnvelope<Series> series(UUID user, MultiValueMap<String, String> parameters) {
    var membership = access.require(user, Permission.ANALYTICS_READ);
    var query = AuthorQuery.series(parameters);
    return envelope(membership.id(), query.window(), () -> source.series(query));
  }

  private <T> AnalyticsEnvelope<T> envelope(
      UUID workspace, AnalyticsWindow window, Supplier<T> result) {
    try {
      return new AnalyticsEnvelope<>(result.get(), meta(workspace, window));
    } catch (AuthorMetrics.NumericRangeException failure) {
      throw new ApiException(503, "NUMERIC_RANGE_UNSUPPORTED", failure.getMessage());
    }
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
        "author_activity",
        clock.instant(),
        new AnalyticsMeta.Coverage(settings.coverageOf(describe().available()), List.of()),
        null,
        null,
        null,
        null);
  }
}
