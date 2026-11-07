package vn.blueskypulse.backend.modules.br1.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.util.MultiValueMap;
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
      java.time.Clock clock) {
    this.clock = clock;
    this.settings = settings;
    this.access = access;
    source =
        settings.mode().equals("fixture")
            ? new FixtureBr1DataSource(mapper)
            : new UnavailableBr1DataSource();
  }

  public Descriptor describe() {
    return source.describe();
  }

  public AnalyticsMeta meta(UUID workspace, Br1Query q) {
    return new AnalyticsMeta(
        workspace,
        settings.mode(),
        source.describe().fixture_id(),
        q == null ? null : new AnalyticsMeta.Window(q.from(), q.to(), q.timezone(), q.bucket()),
        q == null ? null : "post_create",
        clock.instant(),
        new AnalyticsMeta.Coverage(
            source.describe().available() ? "complete" : "unknown", List.of()),
        null,
        null,
        null,
        null);
  }

  public AnalyticsEnvelope<?> get(
      UUID user, String endpoint, MultiValueMap<String, String> params) {
    var member = access.require(user, Permission.ANALYTICS_READ);
    if (endpoint.equals("evidence")) access.require(user, member.id(), Permission.EVIDENCE_READ);
    var q = Br1Query.parse(params, endpoint);
    Object data =
        switch (endpoint) {
          case "labels" -> Map.of("labels", source.labels(q.kind()));
          case "series" -> Map.of("series", source.series(q, q.labels()));
          case "top" -> Map.of("items", source.top(q, q.topN()));
          case "evidence" -> source.evidence(q, q.label(), q.offset(), q.limit());
          default -> throw new IllegalArgumentException("Unknown endpoint");
        };
    return new AnalyticsEnvelope<>(data, meta(member.id(), endpoint.equals("labels") ? null : q));
  }
}
