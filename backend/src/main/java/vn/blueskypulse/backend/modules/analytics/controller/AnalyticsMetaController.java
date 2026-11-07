package vn.blueskypulse.backend.modules.analytics.controller;

import jakarta.servlet.http.HttpServletResponse;
import java.util.Map;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.blueskypulse.backend.modules.analytics.dto.*;
import vn.blueskypulse.backend.modules.analytics.service.AnalyticsMetaService;
import vn.blueskypulse.backend.modules.br1.service.Br1Query;
import vn.blueskypulse.backend.security.SessionPrincipal;

@RestController
public class AnalyticsMetaController {
  private final AnalyticsMetaService service;

  public AnalyticsMetaController(AnalyticsMetaService service) {
    this.service = service;
  }

  @GetMapping("/api/v1/analytics/meta")
  public AnalyticsEnvelope<?> get(
      @AuthenticationPrincipal SessionPrincipal user,
      @RequestParam Map<String, String> params,
      HttpServletResponse response) {
    if (!params.isEmpty()) throw Br1Query.invalid(params.keySet().iterator().next());
    response.setHeader("Cache-Control", "no-store");
    return service.get(user.id());
  }
}
