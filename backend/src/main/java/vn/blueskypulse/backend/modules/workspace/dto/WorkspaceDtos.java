package vn.blueskypulse.backend.modules.workspace.dto;

import java.util.*;
import vn.blueskypulse.backend.modules.permission.service.RoleKind;

public final class WorkspaceDtos {
  private WorkspaceDtos() {}

  public record Create(String name) {}

  public record Update(String name, String description) {}

  public record Pipeline(UUID id, String status) {}

  public record WorkspaceDto(
      UUID id,
      String name,
      String description,
      RoleKind role,
      UUID role_id,
      String role_name,
      List<String> effective_permissions,
      Pipeline pipeline) {}
}
