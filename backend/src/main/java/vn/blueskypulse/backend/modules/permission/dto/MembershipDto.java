package vn.blueskypulse.backend.modules.permission.dto;

import java.util.List;
import java.util.UUID;
import vn.blueskypulse.backend.modules.permission.service.RoleKind;

/** {@code id} is the workspace id; {@code role} is the kind of the member's single role. */
public record MembershipDto(
    UUID id, RoleKind role, UUID role_id, String role_name, List<String> effective_permissions) {}
