package vn.blueskypulse.backend.modules.role.dto;

import java.util.List;
import java.util.UUID;
import vn.blueskypulse.backend.modules.permission.service.RoleKind;

public final class RoleDtos {
  private RoleDtos() {}

  public record RoleSummary(
      UUID id,
      RoleKind kind,
      String name,
      String description,
      int member_count,
      int enabled_count) {}

  public record ActionInfo(String code, boolean assignable, String requires, boolean available) {}

  public record RoleList(List<RoleSummary> roles, List<ActionInfo> actions) {}

  public record AssignedUser(UUID membership_id, UUID user_id, String email, String display_name) {}

  /** {@code default_permissions} is only set for the User role, for Reset to Default. */
  public record RoleDetail(
      UUID id,
      RoleKind kind,
      String name,
      String description,
      List<String> permissions,
      List<String> default_permissions,
      List<AssignedUser> assigned_users,
      boolean can_edit_details,
      boolean can_edit_permissions,
      boolean can_delete) {}

  /** Full replacement. A null list or field means "leave unchanged". */
  public record RoleWrite(
      String name, String description, List<String> permissions, List<String> member_ids) {}
}
