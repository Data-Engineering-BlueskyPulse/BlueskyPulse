package vn.blueskypulse.backend.modules.permission.service;

import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.permission.dto.MembershipDto;
import vn.blueskypulse.backend.modules.permission.repository.MembershipRepository;

@Service
public class WorkspaceAccess {
  private final MembershipRepository memberships;
  private final PermissionPolicy policy;

  public WorkspaceAccess(MembershipRepository memberships, PermissionPolicy policy) {
    this.memberships = memberships;
    this.policy = policy;
  }

  public Optional<MembershipDto> membership(UUID user) {
    return memberships
        .membership(user)
        .map(
            m ->
                new MembershipDto(
                    m.workspaceId(),
                    m.kind(),
                    m.roleId(),
                    m.roleName(),
                    policy.effective(m.kind(), memberships.rolePermissions(m.roleId())).stream()
                        .map(Permission::code)
                        .toList()));
  }

  public MembershipDto current(UUID user) {
    return membership(user)
        .orElseThrow(() -> new ApiException(404, "WORKSPACE_NOT_FOUND", "No workspace found."));
  }

  public MembershipDto require(UUID user, Permission permission) {
    var membership = current(user);
    if (!membership.effective_permissions().contains(permission.code())) {
      throw forbidden();
    }
    return membership;
  }

  public MembershipDto require(UUID user, UUID workspace, Permission permission) {
    var membership = require(user, permission);
    if (!membership.id().equals(workspace)) {
      throw forbidden();
    }
    return membership;
  }

  private ApiException forbidden() {
    return new ApiException(403, "FORBIDDEN", "You do not have permission to perform this action.");
  }
}
