package vn.blueskypulse.backend.modules.watchlist.controller;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.*;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsEnvelope;
import vn.blueskypulse.backend.modules.watchlist.service.WatchlistAnalyticsService;
import vn.blueskypulse.backend.security.SessionPrincipal;

@RestController
@RequestMapping("/api/v1/analytics/watchlists")
public class WatchlistAnalyticsController {
  private final WatchlistAnalyticsService service;

  public WatchlistAnalyticsController(WatchlistAnalyticsService service) {
    this.service = service;
  }

  @GetMapping("/meta")
  public AnalyticsEnvelope<?> meta(
      @AuthenticationPrincipal SessionPrincipal user,
      @RequestParam MultiValueMap<String, String> parameters,
      HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return service.metadata(user.id(), parameters);
  }

  @GetMapping("/catalogue")
  public AnalyticsEnvelope<?> catalogue(
      @AuthenticationPrincipal SessionPrincipal user,
      @RequestParam MultiValueMap<String, String> parameters,
      HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return service.catalogue(user.id(), parameters);
  }

  @GetMapping("/{id}/series")
  public AnalyticsEnvelope<?> series(
      @AuthenticationPrincipal SessionPrincipal user,
      @PathVariable String id,
      @RequestParam MultiValueMap<String, String> parameters,
      HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return service.series(user.id(), id, parameters);
  }

  @GetMapping("/{id}/evidence")
  public AnalyticsEnvelope<?> evidence(
      @AuthenticationPrincipal SessionPrincipal user,
      @PathVariable String id,
      @RequestParam MultiValueMap<String, String> parameters,
      HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return service.evidence(user.id(), id, parameters);
  }
}
