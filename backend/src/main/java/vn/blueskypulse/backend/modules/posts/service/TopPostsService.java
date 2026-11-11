package vn.blueskypulse.backend.modules.posts.service;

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
import vn.blueskypulse.backend.modules.posts.dto.TopPostsDtos.*;

@Service
public class TopPostsService {
  private final TopPostsDataSource source;
  private final AnalyticsSettings settings;
  private final WorkspaceAccess access;
  private final Clock clock;

  public TopPostsService(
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
            () -> new FixtureTopPostsDataSource(mapper),
            () -> new ClickHouseTopPostsDataSource(live),
            UnavailableTopPostsDataSource::new);
  }

  public Descriptor describe() {
    return source.describe();
  }

  public AnalyticsEnvelope<Source> metadata(UUID user, MultiValueMap<String, String> parameters) {
    var membership = access.require(user, Permission.ANALYTICS_READ);
    TopPostsQuery.validateNames(parameters, Set.of());
    var descriptor = describe();
    var defaults =
        descriptor.available()
            ? new Defaults(
                "all",
                null,
                descriptor.to().minus(Duration.ofHours(24)),
                descriptor.to(),
                "Asia/Ho_Chi_Minh",
                10,
                new Weights(1, 1, 1, 1))
            : null;
    var data =
        new Source(
            descriptor.available(),
            descriptor.available() ? null : "SOURCE_NOT_CONNECTED",
            new Capabilities(
                descriptor.available(), descriptor.available() && canReadEvidence(membership)),
            defaults,
            descriptor.available() ? new Bounds(descriptor.from(), descriptor.to()) : null);
    return new AnalyticsEnvelope<>(data, meta(membership.id(), null));
  }

  public AnalyticsEnvelope<Catalogue> catalogue(
      UUID user, MultiValueMap<String, String> parameters) {
    var membership = access.require(user, Permission.ANALYTICS_READ);
    TopPostsQuery.validateNames(parameters, Set.of());
    return new AnalyticsEnvelope<>(source.catalogue(), meta(membership.id(), null));
  }

  public AnalyticsEnvelope<Ranking> ranking(UUID user, MultiValueMap<String, String> parameters) {
    var membership = access.require(user, Permission.ANALYTICS_READ);
    var query = TopPostsQuery.ranking(parameters);
    Ranking result = source.ranking(query);
    if (!canReadEvidence(membership))
      result =
          new Ranking(
              result.scope(),
              result.weights(),
              result.top_n(),
              result.items().stream().map(RankedPost::restricted).toList());
    return new AnalyticsEnvelope<>(result, meta(membership.id(), query.window()));
  }

  public AnalyticsEnvelope<Detail> detail(UUID user, MultiValueMap<String, String> parameters) {
    var membership = access.require(user, Permission.ANALYTICS_READ);
    access.require(user, membership.id(), Permission.EVIDENCE_READ);
    var query = TopPostsQuery.detail(parameters);
    return new AnalyticsEnvelope<>(
        source.detail(query, query.subjectUri()), meta(membership.id(), query.window()));
  }

  private boolean canReadEvidence(MembershipDto membership) {
    return membership.effective_permissions().contains(Permission.EVIDENCE_READ.code());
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
        "interaction_event",
        clock.instant(),
        new AnalyticsMeta.Coverage(settings.coverageOf(describe().available()), List.of()),
        null,
        null,
        null,
        null);
  }
}
