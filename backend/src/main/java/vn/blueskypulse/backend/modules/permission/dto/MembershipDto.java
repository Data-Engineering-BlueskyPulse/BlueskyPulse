package vn.blueskypulse.backend.modules.permission.dto;

import java.util.List;
import java.util.UUID;
import vn.blueskypulse.backend.modules.permission.service.PermissionPolicy.Role;

public record MembershipDto(UUID id, Role role, List<String> effective_permissions) {}
