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
  private final Br1DataSource source;
  private final WorkspaceAccess access;
  private final AnalyticsSettings settings;

  public Br1Service(
      AnalyticsSettings settings, WorkspaceAccess access, ObjectMapper mapper, LiveAnalytics live) {
    this.settings = settings;
    this.access = access;
    source =
        settings.source(
            () -> new FixtureBr1DataSource(mapper), () -> new ClickHouseBr1DataSource(live));
  }

  public SourceDescriptor describe() {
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

  /** Meta of a read without a time window; it counts nothing, so it carries no unit. */
  public AnalyticsMeta meta(UUID workspace) {
    return settings.meta(workspace, source.describe(), null, null);
  }

  private AnalyticsMeta meta(UUID workspace, Br1Query query) {
    var window = new AnalyticsWindow(query.from(), query.to(), query.bucket(), query.timezone());
    return settings.meta(workspace, source.describe(), window, "post_create");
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
        data, endpoint.equals("labels") ? meta(membership.id()) : meta(membership.id(), query));
  }
}
