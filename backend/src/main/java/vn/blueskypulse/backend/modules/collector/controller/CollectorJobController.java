package vn.blueskypulse.backend.modules.collector.controller;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.blueskypulse.backend.modules.collector.dto.CollectorJobDtos.*;
import vn.blueskypulse.backend.modules.collector.service.CollectorJobService;
import vn.blueskypulse.backend.security.SessionPrincipal;

@RestController
@RequestMapping("/api/v1/collector/jobs")
public class CollectorJobController {
  private final CollectorJobService service;

  public CollectorJobController(CollectorJobService service) {
    this.service = service;
  }

  @GetMapping
  public JobsResponse list(@AuthenticationPrincipal SessionPrincipal user) {
    return service.list(user.id());
  }

  @GetMapping("/{jobId}")
  public JobDetail get(
      @AuthenticationPrincipal SessionPrincipal user, @PathVariable long jobId) {
    return service.get(user.id(), jobId);
  }

  @PostMapping("/realtime")
  @ResponseStatus(HttpStatus.CREATED)
  public CreatedJob createRealtime(
      @AuthenticationPrincipal SessionPrincipal user, @RequestBody CreateRealtimeRequest body) {
    return service.createRealtime(user.id(), body);
  }

  @PostMapping("/backfill")
  @ResponseStatus(HttpStatus.CREATED)
  public CreatedJob createBackfill(
      @AuthenticationPrincipal SessionPrincipal user, @RequestBody CreateBackfillRequest body) {
    return service.createBackfill(user.id(), body);
  }

  @PostMapping("/{jobId}/pause")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void pause(@AuthenticationPrincipal SessionPrincipal user, @PathVariable long jobId) {
    service.pause(user.id(), jobId);
  }

  @PostMapping("/{jobId}/resume")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void resume(@AuthenticationPrincipal SessionPrincipal user, @PathVariable long jobId) {
    service.resume(user.id(), jobId);
  }

  @PostMapping("/{jobId}/cancel")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void cancel(@AuthenticationPrincipal SessionPrincipal user, @PathVariable long jobId) {
    service.cancel(user.id(), jobId);
  }

  @PostMapping("/{jobId}/retry")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void retry(@AuthenticationPrincipal SessionPrincipal user, @PathVariable long jobId) {
    service.retry(user.id(), jobId);
  }
}
