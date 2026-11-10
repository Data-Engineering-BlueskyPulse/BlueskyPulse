package vn.blueskypulse.backend.modules.invitation.dto;

import java.time.OffsetDateTime;
import java.util.UUID;
import vn.blueskypulse.backend.modules.permission.service.RoleKind;

public final class InvitationDtos {
  private InvitationDtos() {}

  public record Create(String email, String role_id) {}

  public record Accept(String code) {}

  public record InvitationDto(
      UUID id,
      String email,
      RoleKind role,
      UUID role_id,
      String role_name,
      String invited_by_name,
      OffsetDateTime created_at,
      OffsetDateTime expires_at) {}

  /** The code is returned only once, when the invitation is created. */
  public record Created(InvitationDto invitation, String code) {}

  public record ReceivedInvitation(
      UUID id,
      String workspace_name,
      String invited_by_name,
      RoleKind role,
      String role_name,
      OffsetDateTime expires_at) {}
}
