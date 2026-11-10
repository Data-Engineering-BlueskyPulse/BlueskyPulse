package vn.blueskypulse.backend.modules.role.controller;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.blueskypulse.backend.modules.role.dto.RoleDtos.*;
import vn.blueskypulse.backend.modules.role.service.RoleService;
import vn.blueskypulse.backend.security.SessionPrincipal;

@RestController
@RequestMapping("/api/v1/workspace/roles")
public class RoleController {
  private final RoleService service;

  public RoleController(RoleService service) {
    this.service = service;
  }

  @GetMapping
  public RoleList list(@AuthenticationPrincipal SessionPrincipal user) {
    return service.list(user.id());
  }

  @GetMapping("/{roleId}")
  public RoleDetail detail(
      @AuthenticationPrincipal SessionPrincipal user, @PathVariable String roleId) {
    return service.detail(user.id(), roleId);
  }

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  public RoleDetail create(
      @AuthenticationPrincipal SessionPrincipal user, @RequestBody RoleWrite body) {
    return service.create(user.id(), body);
  }

  @PutMapping("/{roleId}")
  public RoleDetail update(
      @AuthenticationPrincipal SessionPrincipal user,
      @PathVariable String roleId,
      @RequestBody RoleWrite body) {
    return service.update(user.id(), roleId, body);
  }

  @DeleteMapping("/{roleId}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void delete(@AuthenticationPrincipal SessionPrincipal user, @PathVariable String roleId) {
    service.delete(user.id(), roleId);
  }
}
