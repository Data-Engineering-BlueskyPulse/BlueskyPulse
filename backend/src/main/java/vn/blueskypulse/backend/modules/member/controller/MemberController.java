package vn.blueskypulse.backend.modules.member.controller;

import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.blueskypulse.backend.modules.member.dto.MemberDtos.*;
import vn.blueskypulse.backend.modules.member.service.MemberService;
import vn.blueskypulse.backend.security.SessionPrincipal;

@RestController
@RequestMapping("/api/v1/workspace")
public class MemberController {
  private final MemberService service;

  public MemberController(MemberService service) {
    this.service = service;
  }

  @GetMapping("/members")
  public List<MemberDto> list(@AuthenticationPrincipal SessionPrincipal user) {
    return service.list(user.id());
  }

  @PutMapping("/members/{membershipId}/role")
  public MemberDto changeRole(
      @AuthenticationPrincipal SessionPrincipal user,
      @PathVariable String membershipId,
      @RequestBody RoleChange body) {
    return service.changeRole(user.id(), membershipId, body.role());
  }

  @DeleteMapping("/members/{membershipId}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void remove(
      @AuthenticationPrincipal SessionPrincipal user, @PathVariable String membershipId) {
    service.remove(user.id(), membershipId);
  }

  @GetMapping("/members/{membershipId}/permissions")
  public MemberPermissions permissions(
      @AuthenticationPrincipal SessionPrincipal user, @PathVariable String membershipId) {
    return service.permissions(user.id(), membershipId);
  }

  @PutMapping("/members/{membershipId}/permissions")
  public MemberPermissions updatePermissions(
      @AuthenticationPrincipal SessionPrincipal user,
      @PathVariable String membershipId,
      @RequestBody PermissionsUpdate body) {
    return service.updatePermissions(user.id(), membershipId, body.overrides());
  }

  @GetMapping("/roles")
  public Roles roles(@AuthenticationPrincipal SessionPrincipal user) {
    return service.roles(user.id());
  }
}
