package vn.blueskypulse.backend.modules.invitation.controller;

import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.blueskypulse.backend.modules.invitation.dto.InvitationDtos.*;
import vn.blueskypulse.backend.modules.invitation.service.InvitationService;
import vn.blueskypulse.backend.security.SessionPrincipal;

@RestController
@RequestMapping("/api/v1")
public class InvitationController {
  private final InvitationService service;

  public InvitationController(InvitationService service) {
    this.service = service;
  }

  @GetMapping("/workspace/invitations")
  public List<InvitationDto> openInvitations(@AuthenticationPrincipal SessionPrincipal user) {
    return service.openInvitations(user.id());
  }

  @PostMapping("/workspace/invitations")
  @ResponseStatus(HttpStatus.CREATED)
  public Created create(@AuthenticationPrincipal SessionPrincipal user, @RequestBody Create body) {
    return service.create(user.id(), body.email(), body.role_id());
  }

  @DeleteMapping("/workspace/invitations/{invitationId}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void revoke(
      @AuthenticationPrincipal SessionPrincipal user, @PathVariable String invitationId) {
    service.revoke(user.id(), invitationId);
  }

  @GetMapping("/invitations/mine")
  public List<ReceivedInvitation> received(@AuthenticationPrincipal SessionPrincipal user) {
    return service.received(user.email());
  }

  @PostMapping("/invitations/{invitationId}/accept")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void accept(
      @AuthenticationPrincipal SessionPrincipal user,
      @PathVariable String invitationId,
      @RequestBody Accept body) {
    service.accept(user.id(), user.email(), invitationId, body.code());
  }

  @PostMapping("/invitations/{invitationId}/reject")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void reject(
      @AuthenticationPrincipal SessionPrincipal user, @PathVariable String invitationId) {
    service.reject(user.email(), invitationId);
  }
}
