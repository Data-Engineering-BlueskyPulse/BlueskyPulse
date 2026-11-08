package vn.blueskypulse.backend.modules.authors.controller;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.*;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsEnvelope;
import vn.blueskypulse.backend.modules.authors.dto.AuthorAnalyticsDtos.*;
import vn.blueskypulse.backend.modules.authors.service.AuthorAnalyticsService;
import vn.blueskypulse.backend.security.SessionPrincipal;

@RestController
@RequestMapping("/api/v1/analytics/authors")
public class AuthorAnalyticsController {
  private final AuthorAnalyticsService service;

  public AuthorAnalyticsController(AuthorAnalyticsService service) {
    this.service = service;
  }

  @GetMapping("/meta")
  public AnalyticsEnvelope<Source> metadata(
      @AuthenticationPrincipal SessionPrincipal user,
      @RequestParam MultiValueMap<String, String> parameters,
      HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return service.metadata(user.id(), parameters);
  }

  @GetMapping("/catalogue")
  public AnalyticsEnvelope<Catalogue> catalogue(
      @AuthenticationPrincipal SessionPrincipal user,
      @RequestParam MultiValueMap<String, String> parameters,
      HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return service.catalogue(user.id(), parameters);
  }

  @GetMapping("/ranking")
  public AnalyticsEnvelope<Ranking> ranking(
      @AuthenticationPrincipal SessionPrincipal user,
      @RequestParam MultiValueMap<String, String> parameters,
      HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return service.ranking(user.id(), parameters);
  }

  @GetMapping("/series")
  public AnalyticsEnvelope<Series> series(
      @AuthenticationPrincipal SessionPrincipal user,
      @RequestParam MultiValueMap<String, String> parameters,
      HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return service.series(user.id(), parameters);
  }
}
