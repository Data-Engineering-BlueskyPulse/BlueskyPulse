package vn.blueskypulse.backend.modules.member.service;

import java.util.Map;
import java.util.UUID;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.role.repository.RoleRepository;
import vn.blueskypulse.backend.modules.role.repository.RoleRepository.RoleRow;

/** Resolves a role id sent in a request body; anything not in the workspace is a field error. */
public final class RoleReference {
  private RoleReference() {}

  public static RoleRow require(RoleRepository roles, UUID workspace, String roleId, String field) {
    try {
      return roles
          .find(workspace, UUID.fromString(roleId == null ? "" : roleId))
          .orElseThrow(() -> invalid(field));
    } catch (IllegalArgumentException e) {
      throw invalid(field);
    }
  }

  private static ApiException invalid(String field) {
    return new ApiException(
        400, "VALIDATION_ERROR", "Please check your information.", Map.of(field, "Choose a role."));
  }
}
