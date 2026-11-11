package vn.blueskypulse.backend.modules.br1.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.util.MultiValueMap;
import vn.blueskypulse.backend.modules.analytics.clickhouse.LiveAnalytics;
import vn.blueskypulse.backend.modules.analytics.dto.*;
import vn.blueskypulse.backend.modules.analytics.service.AnalyticsSettings;
import vn.blueskypulse.backend.modules.br1.dto.Br1Dtos.*;
import vn.blueskypulse.backend.modules.permission.service.*;

@Service
public class Br1Service {
  private final java.time.Clock clock;
  private final Br1DataSource source;
  private final WorkspaceAccess access;
  private final AnalyticsSettings settings;

  public Br1Service(
      AnalyticsSettings settings,
      WorkspaceAccess access,
      ObjectMapper mapper,
      java.time.Clock clock,
      LiveAnalytics live) {
    this.clock = clock;
    this.settings = settings;
    this.access = access;
    source =
        settings.source(
            () -> new FixtureBr1DataSource(mapper),
            () -> new ClickHouseBr1DataSource(live),
            UnavailableBr1DataSource::new);
  }

  public Descriptor describe() {
    return source.describe();
  }

  /** The demo opens on its busiest day; live data opens on its latest 24 hours. */
  public java.time.Instant defaultWindowStart() {
    if (settings.mode().equals("fixture")) return java.time.Instant.parse("2026-11-01T00:00:00Z");
    var descriptor = source.describe();
    var dayBefore = descriptor.to().minus(java.time.Duration.ofHours(24));
    return dayBefore.isBefore(descriptor.from()) ? descriptor.from() : dayBefore;
  }

  /** Topics a new viewer starts with: the demo topic, or the first live one. */
  public List<String> defaultTopicIds() {
    if (settings.mode().equals("fixture")) return List.of("tech");
    return source.labels("topic").stream().limit(1).map(Label::id).toList();
  }

  public AnalyticsMeta meta(UUID workspace, Br1Query query) {
    return new AnalyticsMeta(
        workspace,
        settings.mode(),
        source.describe().fixture_id(),
        query == null
            ? null
            : new AnalyticsMeta.Window(query.from(), query.to(), query.timezone(), query.bucket()),
        query == null ? null : "post_create",
        clock.instant(),
        new AnalyticsMeta.Coverage(settings.coverageOf(source.describe().available()), List.of()),
        null,
        null,
        null,
        null);
  }

  public AnalyticsEnvelope<?> get(
      UUID user, String endpoint, MultiValueMap<String, String> parameters) {
    var membership = access.require(user, Permission.ANALYTICS_READ);
    if (endpoint.equals("evidence"))
      access.require(user, membership.id(), Permission.EVIDENCE_READ);
    var query = Br1Query.parse(parameters, endpoint);
    Object data =
        switch (endpoint) {
          case "labels" -> Map.of("labels", source.labels(query.kind()));
          case "series" -> Map.of("series", source.series(query, query.labels()));
          case "top" -> Map.of("items", source.top(query, query.topN()));
          case "evidence" -> source.evidence(query, query.label(), query.offset(), query.limit());
          default -> throw new IllegalArgumentException("Unknown endpoint");
        };
    return new AnalyticsEnvelope<>(
        data, meta(membership.id(), endpoint.equals("labels") ? null : query));
  }
}
