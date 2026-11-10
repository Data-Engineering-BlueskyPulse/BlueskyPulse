package vn.blueskypulse.backend.modules.member.dto;

import java.util.UUID;
import vn.blueskypulse.backend.modules.permission.service.RoleKind;

public final class MemberDtos {
  private MemberDtos() {}

  public record MemberDto(
      UUID membership_id,
      UUID user_id,
      String email,
      String display_name,
      RoleKind role,
      UUID role_id,
      String role_name,
      boolean is_self) {}

  public record RoleChange(String role_id) {}
}
