package vn.blueskypulse.backend.modules.br1.controller;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.*;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsEnvelope;
import vn.blueskypulse.backend.modules.br1.service.Br1Service;
import vn.blueskypulse.backend.security.SessionPrincipal;

@RestController
@RequestMapping("/api/v1/analytics/br1")
public class Br1Controller {
  private final Br1Service service;

  public Br1Controller(Br1Service service) {
    this.service = service;
  }

  @GetMapping({"/labels", "/series", "/top", "/evidence"})
  public AnalyticsEnvelope<?> get(
      @AuthenticationPrincipal SessionPrincipal user,
      @RequestParam MultiValueMap<String, String> params,
      jakarta.servlet.http.HttpServletRequest request,
      HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    String path = request.getRequestURI();
    return service.get(user.id(), path.substring(path.lastIndexOf('/') + 1), params);
  }
}
