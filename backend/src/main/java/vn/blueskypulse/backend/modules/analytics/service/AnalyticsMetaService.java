package vn.blueskypulse.backend.modules.analytics.service;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;
import vn.blueskypulse.backend.modules.activityhours.service.ActivityHourService;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsEnvelope;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsMetaData;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsMetaData.*;
import vn.blueskypulse.backend.modules.authors.service.AuthorAnalyticsService;
import vn.blueskypulse.backend.modules.br1.service.Br1Service;
import vn.blueskypulse.backend.modules.languages.service.LanguageAnalyticsService;
import vn.blueskypulse.backend.modules.permission.service.Permission;
import vn.blueskypulse.backend.modules.permission.service.WorkspaceAccess;
import vn.blueskypulse.backend.modules.posts.service.TopPostsService;
import vn.blueskypulse.backend.modules.watchlist.service.WatchlistAnalyticsService;

@Service
public class AnalyticsMetaService {
  private final Br1Service br1;
  private final WatchlistAnalyticsService watchlists;
  private final TopPostsService posts;
  private final LanguageAnalyticsService languages;
  private final WorkspaceAccess access;
  private final AuthorAnalyticsService authors;
  private final ActivityHourService activityHours;

  public AnalyticsMetaService(
      Br1Service br1,
      WorkspaceAccess access,
      WatchlistAnalyticsService watchlists,
      TopPostsService posts,
      LanguageAnalyticsService languages,
      AuthorAnalyticsService authors,
      ActivityHourService activityHours) {
    this.authors = authors;
    this.activityHours = activityHours;
    this.languages = languages;
    this.posts = posts;
    this.br1 = br1;
    this.watchlists = watchlists;
    this.access = access;
  }

  public AnalyticsEnvelope<AnalyticsMetaData> get(UUID user) {
    var membership = access.require(user, Permission.ANALYTICS_READ);
    var descriptor = br1.describe();
    boolean available = descriptor.available();
    boolean evidence = available && membership.effective_permissions().contains("evidence.read");
    var defaults =
        available
            ? new Defaults(
                "topic",
                List.of("tech"),
                Instant.parse("2026-11-01T00:00:00Z"),
                descriptor.to(),
                "hour",
                "Asia/Ho_Chi_Minh",
                10)
            : null;
    var bounds = available ? new Bounds(descriptor.from(), descriptor.to()) : null;
    var data =
        new AnalyticsMetaData(
            available,
            available ? null : "SOURCE_NOT_CONNECTED",
            new Capabilities(
                available,
                evidence,
                watchlists.describe().available()
                    && membership
                        .effective_permissions()
                        .contains(Permission.WATCHLISTS_READ.code()),
                posts.describe().available(),
                languages.describe().available(),
                authors.describe().available(),
                activityHours.describe().available()),
            defaults,
            bounds);
    return new AnalyticsEnvelope<>(data, br1.meta(membership.id(), null));
  }
}
