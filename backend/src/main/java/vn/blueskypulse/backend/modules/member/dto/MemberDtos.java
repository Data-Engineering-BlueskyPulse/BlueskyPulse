package vn.blueskypulse.backend.modules.member.dto;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import vn.blueskypulse.backend.modules.permission.service.PermissionPolicy.Role;

public final class MemberDtos {
  private MemberDtos() {}

  public record MemberDto(
      UUID membership_id,
      UUID user_id,
      String email,
      String display_name,
      Role role,
      boolean is_self,
      boolean has_overrides) {}

  public record RoleChange(String role) {}

  public record PermissionsUpdate(Map<String, String> overrides) {}

  public record ActionState(
      String code,
      boolean role_default,
      String override,
      boolean effective,
      boolean overridable,
      String requires,
      boolean available) {}

  public record MemberPermissions(
      UUID membership_id, String email, Role role, List<ActionState> actions) {}

  public record RoleAction(
      String code,
      boolean admin,
      boolean user,
      boolean overridable,
      String requires,
      boolean available) {}

  public record Roles(List<RoleAction> actions) {}
}
