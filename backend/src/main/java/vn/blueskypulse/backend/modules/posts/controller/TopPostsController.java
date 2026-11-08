package vn.blueskypulse.backend.modules.posts.controller;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.*;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsEnvelope;
import vn.blueskypulse.backend.modules.posts.dto.TopPostsDtos.*;
import vn.blueskypulse.backend.modules.posts.service.TopPostsService;
import vn.blueskypulse.backend.security.SessionPrincipal;

@RestController
@RequestMapping("/api/v1/analytics/posts")
public class TopPostsController {
  private final TopPostsService service;

  public TopPostsController(TopPostsService service) {
    this.service = service;
  }

  @GetMapping("/meta")
  public AnalyticsEnvelope<Source> meta(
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

  @GetMapping("/detail")
  public AnalyticsEnvelope<Detail> detail(
      @AuthenticationPrincipal SessionPrincipal user,
      @RequestParam MultiValueMap<String, String> parameters,
      HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return service.detail(user.id(), parameters);
  }
}
