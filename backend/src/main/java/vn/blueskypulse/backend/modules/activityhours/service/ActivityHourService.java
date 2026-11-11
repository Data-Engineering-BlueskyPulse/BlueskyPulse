package vn.blueskypulse.backend.modules.activityhours.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.*;
import java.util.*;
import java.util.function.Function;
import org.springframework.stereotype.Service;
import org.springframework.util.MultiValueMap;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.activityhours.domain.*;
import vn.blueskypulse.backend.modules.activityhours.dto.ActivityHourDtos.*;
import vn.blueskypulse.backend.modules.analytics.clickhouse.LiveAnalytics;
import vn.blueskypulse.backend.modules.analytics.dto.*;
import vn.blueskypulse.backend.modules.analytics.service.AnalyticsSettings;
import vn.blueskypulse.backend.modules.permission.service.*;

@Service
public class ActivityHourService {
  private final ActivityHourDataSource source;
  private final AnalyticsSettings settings;
  private final WorkspaceAccess access;
  private final Clock clock;
  private final ActivityHourCalculator calculator = new ActivityHourCalculator();

  public ActivityHourService(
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
            () -> new FixtureActivityHourDataSource(mapper),
            () -> new ClickHouseActivityHourDataSource(live),
            UnavailableActivityHourDataSource::new);
  }

  public Descriptor describe() {
    return source.describe();
  }

  public AnalyticsEnvelope<Source> metadata(UUID user, MultiValueMap<String, String> parameters) {
    var membership = access.require(user, Permission.ANALYTICS_READ);
    ActivityHourQuery.empty(parameters);
    var descriptor = describe();
    boolean available = descriptor.available();
    var defaults =
        available
            ? new Defaults(
                "all",
                null,
                descriptor.to().minus(Duration.ofDays(28)),
                descriptor.to(),
                "Asia/Ho_Chi_Minh",
                "new_post_count",
                10)
            : null;
    return new AnalyticsEnvelope<>(
        new Source(
            available,
            available ? null : "SOURCE_NOT_CONNECTED",
            new Capabilities(available, available),
            defaults,
            available ? new Bounds(descriptor.from(), descriptor.to()) : null,
            ActivityHourQuery.ZONES,
            new Limits(168, 1344, 168)),
        meta(membership.id(), null, null));
  }

  public AnalyticsEnvelope<Catalogue> catalogue(
      UUID user, MultiValueMap<String, String> parameters) {
    var membership = access.require(user, Permission.ANALYTICS_READ);
    ActivityHourQuery.empty(parameters);
    return new AnalyticsEnvelope<>(source.catalogue(), meta(membership.id(), null, null));
  }

  public AnalyticsEnvelope<Heatmap> heatmap(UUID user, MultiValueMap<String, String> parameters) {
    var membership = access.require(user, Permission.ANALYTICS_READ);
    var query = ActivityHourQuery.heatmap(parameters);
    return calculate(membership.id(), query, snapshot -> calculator.heatmap(snapshot, query));
  }

  public AnalyticsEnvelope<Occurrences> occurrences(
      UUID user, MultiValueMap<String, String> parameters) {
    var membership = access.require(user, Permission.ANALYTICS_READ);
    var query = ActivityHourQuery.occurrences(parameters);
    return calculate(
        membership.id(),
        query,
        snapshot -> calculator.occurrences(snapshot, query, query.weekday(), query.hour()));
  }

  private <T> AnalyticsEnvelope<T> calculate(
      UUID workspace, ActivityHourQuery query, Function<ActivityHourSnapshot, T> result) {
    try {
      var snapshot = source.load(query);
      return new AnalyticsEnvelope<>(result.apply(snapshot), meta(workspace, query, snapshot));
    } catch (ActivityHourCalculator.NumericRangeException error) {
      throw new ApiException(503, "NUMERIC_RANGE_UNSUPPORTED", error.getMessage());
    }
  }

  private AnalyticsMeta meta(
      UUID workspace, ActivityHourQuery query, ActivityHourSnapshot snapshot) {
    var gaps =
        snapshot == null
            ? List.<Object>of()
            : calculator.gaps(snapshot).stream().map(gap -> (Object) gap).toList();
    String status =
        snapshot == null
            ? "unknown"
            : gaps.isEmpty()
                ? "complete"
                : snapshot.hours().stream().allMatch(row -> row.status().equals("unknown"))
                    ? "unknown"
                    : "partial";
    return new AnalyticsMeta(
        workspace,
        settings.mode(),
        describe().fixture_id(),
        query == null
            ? null
            : new AnalyticsMeta.Window(
                query.window().from(), query.window().to(), query.window().timezone(), "hour"),
        "activity_hours",
        clock.instant(),
        new AnalyticsMeta.Coverage(status, gaps),
        null,
        null,
        null,
        null);
  }
}
