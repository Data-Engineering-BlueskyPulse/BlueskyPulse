package vn.blueskypulse.backend.modules.workspace.dto;

import java.util.*;
import vn.blueskypulse.backend.modules.permission.service.PermissionPolicy.Role;

public final class WorkspaceDtos {
  private WorkspaceDtos() {}

  public record Create(String name) {}

  public record Update(String name, String description) {}

  public record Pipeline(UUID id, String status) {}

  public record WorkspaceDto(
      UUID id,
      String name,
      String description,
      Role role,
      List<String> effective_permissions,
      Pipeline pipeline) {}
}
