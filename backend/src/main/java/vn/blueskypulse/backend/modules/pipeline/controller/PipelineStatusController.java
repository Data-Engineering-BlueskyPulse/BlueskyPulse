package vn.blueskypulse.backend.modules.pipeline.controller;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.blueskypulse.backend.modules.pipeline.dto.PipelineStatus;
import vn.blueskypulse.backend.modules.pipeline.service.PipelineStatusService;
import vn.blueskypulse.backend.security.SessionPrincipal;

@RestController
public class PipelineStatusController {
  private final PipelineStatusService service;

  public PipelineStatusController(PipelineStatusService service) {
    this.service = service;
  }

  @GetMapping("/api/v1/pipeline/status")
  public PipelineStatus get(
      @AuthenticationPrincipal SessionPrincipal user, HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return service.get(user.id());
  }
}
