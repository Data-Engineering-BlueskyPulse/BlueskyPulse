package vn.blueskypulse.backend.modules.activityhours.controller;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.*;
import vn.blueskypulse.backend.modules.activityhours.dto.ActivityHourDtos.*;
import vn.blueskypulse.backend.modules.activityhours.service.ActivityHourService;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsEnvelope;
import vn.blueskypulse.backend.security.SessionPrincipal;

@RestController
@RequestMapping("/api/v1/analytics/activity-hours")
public class ActivityHourController {
  private final ActivityHourService service;

  public ActivityHourController(ActivityHourService service) {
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

  @GetMapping("/heatmap")
  public AnalyticsEnvelope<Heatmap> heatmap(
      @AuthenticationPrincipal SessionPrincipal user,
      @RequestParam MultiValueMap<String, String> parameters,
      HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return service.heatmap(user.id(), parameters);
  }

  @GetMapping("/occurrences")
  public AnalyticsEnvelope<Occurrences> occurrences(
      @AuthenticationPrincipal SessionPrincipal user,
      @RequestParam MultiValueMap<String, String> parameters,
      HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return service.occurrences(user.id(), parameters);
  }
}
