package vn.blueskypulse.backend.modules.languages.service;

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
import vn.blueskypulse.backend.modules.languages.domain.LanguageMetrics;
import vn.blueskypulse.backend.modules.languages.dto.LanguageAnalyticsDtos.*;
import vn.blueskypulse.backend.modules.permission.service.*;

@Service
public class LanguageAnalyticsService {
  private final LanguageDataSource source;
  private final AnalyticsSettings settings;
  private final WorkspaceAccess access;
  private final Clock clock;

  public LanguageAnalyticsService(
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
            () -> new FixtureLanguageDataSource(mapper),
            () -> new ClickHouseLanguageDataSource(live),
            UnavailableLanguageDataSource::new);
  }

  public Descriptor describe() {
    return source.describe();
  }

  public AnalyticsEnvelope<Source> metadata(UUID user, MultiValueMap<String, String> parameters) {
    var membership = access.require(user, Permission.ANALYTICS_READ);
    LanguageQuery.validateNames(parameters, Set.of());
    var descriptor = describe();
    boolean available = descriptor.available();
    var defaults =
        available
            ? new Defaults(
                "all",
                null,
                defaultLanguages(),
                descriptor.to().minus(Duration.ofHours(24)),
                descriptor.to(),
                "Asia/Ho_Chi_Minh")
            : null;
    return envelope(
        membership.id(),
        null,
        () ->
            new Source(
                available,
                available ? null : "SOURCE_NOT_CONNECTED",
                new Capabilities(available, available, available),
                defaults,
                available ? new Bounds(descriptor.from(), descriptor.to()) : null));
  }

  /** The demo languages, or up to three languages that have live activity. */
  private List<String> defaultLanguages() {
    if (settings.mode().equals("fixture")) return List.of("en", "vi", "unknown");
    return source.catalogue().languages().stream().limit(3).map(Language::code).toList();
  }

  public AnalyticsEnvelope<Catalogue> catalogue(
      UUID user, MultiValueMap<String, String> parameters) {
    var membership = access.require(user, Permission.ANALYTICS_READ);
    LanguageQuery.validateNames(parameters, Set.of());
    return envelope(membership.id(), null, source::catalogue);
  }

  public AnalyticsEnvelope<Comparison> comparison(
      UUID user, MultiValueMap<String, String> parameters) {
    var membership = access.require(user, Permission.ANALYTICS_READ);
    var query = LanguageQuery.comparison(parameters);
    return envelope(membership.id(), query.window(), () -> source.compare(query));
  }

  public AnalyticsEnvelope<Series> series(UUID user, MultiValueMap<String, String> parameters) {
    var membership = access.require(user, Permission.ANALYTICS_READ);
    var query = LanguageQuery.comparison(parameters);
    return envelope(membership.id(), query.window(), () -> source.series(query));
  }

  public AnalyticsEnvelope<TopHashtags> topHashtags(
      UUID user, MultiValueMap<String, String> parameters) {
    var membership = access.require(user, Permission.ANALYTICS_READ);
    var query = LanguageQuery.topHashtags(parameters);
    return envelope(membership.id(), query.window(), () -> source.topHashtags(query));
  }

  private <T> AnalyticsEnvelope<T> envelope(
      UUID workspace, AnalyticsWindow window, Supplier<T> result) {
    try {
      return new AnalyticsEnvelope<>(result.get(), meta(workspace, window));
    } catch (LanguageMetrics.NumericRangeException exception) {
      throw new ApiException(503, "NUMERIC_RANGE_UNSUPPORTED", exception.getMessage());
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
        "language_activity",
        clock.instant(),
        new AnalyticsMeta.Coverage(settings.coverageOf(describe().available()), List.of()),
        null,
        null,
        null,
        null);
  }
}
