package vn.blueskypulse.backend.modules.languages.controller;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.*;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsEnvelope;
import vn.blueskypulse.backend.modules.languages.dto.LanguageAnalyticsDtos.*;
import vn.blueskypulse.backend.modules.languages.service.LanguageAnalyticsService;
import vn.blueskypulse.backend.security.SessionPrincipal;

@RestController
@RequestMapping("/api/v1/analytics/languages")
public class LanguageAnalyticsController {
  private final LanguageAnalyticsService service;

  public LanguageAnalyticsController(LanguageAnalyticsService service) {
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

  @GetMapping("/comparison")
  public AnalyticsEnvelope<Comparison> comparison(
      @AuthenticationPrincipal SessionPrincipal user,
      @RequestParam MultiValueMap<String, String> parameters,
      HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return service.comparison(user.id(), parameters);
  }

  @GetMapping("/series")
  public AnalyticsEnvelope<Series> series(
      @AuthenticationPrincipal SessionPrincipal user,
      @RequestParam MultiValueMap<String, String> parameters,
      HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return service.series(user.id(), parameters);
  }

  @GetMapping("/top-hashtags")
  public AnalyticsEnvelope<TopHashtags> topHashtags(
      @AuthenticationPrincipal SessionPrincipal user,
      @RequestParam MultiValueMap<String, String> parameters,
      HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return service.topHashtags(user.id(), parameters);
  }
}
