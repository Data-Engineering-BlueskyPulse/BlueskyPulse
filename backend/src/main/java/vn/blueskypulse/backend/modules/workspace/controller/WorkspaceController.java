package vn.blueskypulse.backend.modules.workspace.controller;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.blueskypulse.backend.modules.workspace.dto.WorkspaceDtos.*;
import vn.blueskypulse.backend.modules.workspace.service.WorkspaceService;
import vn.blueskypulse.backend.security.SessionPrincipal;

@RestController
@RequestMapping("/api/v1/workspace")
public class WorkspaceController {
  private final WorkspaceService service;

  public WorkspaceController(WorkspaceService service) {
    this.service = service;
  }

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  public WorkspaceDto create(
      @AuthenticationPrincipal SessionPrincipal user, @RequestBody Create body) {
    return service.create(user.id(), body.name());
  }

  @GetMapping
  public WorkspaceDto get(@AuthenticationPrincipal SessionPrincipal user) {
    return service.get(user.id());
  }

  @PutMapping
  public WorkspaceDto update(
      @AuthenticationPrincipal SessionPrincipal user, @RequestBody Update body) {
    return service.update(user.id(), body.name(), body.description());
  }
}
