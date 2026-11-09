package vn.blueskypulse.backend.modules.member.service;

import java.util.Map;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.permission.service.PermissionPolicy.Role;

public final class RoleInput {
  private RoleInput() {}

  public static Role parse(String value) {
    if ("ADMIN".equals(value)) return Role.ADMIN;
    if ("USER".equals(value)) return Role.USER;
    throw new ApiException(
        400,
        "VALIDATION_ERROR",
        "Please check your information.",
        Map.of("role", "Choose Admin or User."));
  }
}
