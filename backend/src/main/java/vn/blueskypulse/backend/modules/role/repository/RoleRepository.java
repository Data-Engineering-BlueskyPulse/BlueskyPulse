package vn.blueskypulse.backend.modules.role.repository;

import java.util.EnumSet;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import vn.blueskypulse.backend.modules.permission.service.Permission;
import vn.blueskypulse.backend.modules.permission.service.PermissionPolicy;
import vn.blueskypulse.backend.modules.permission.service.RoleKind;

@Repository
public class RoleRepository {
  public record RoleRow(
      UUID id, UUID workspaceId, String builtinCode, String name, String description) {
    public RoleKind kind() {
      return RoleKind.ofBuiltinCode(builtinCode);
    }
  }

  private static final String ROLE_COLUMNS =
      "SELECT id, workspace_id, builtin_code, name, description FROM app.workspace_role";
  private static final String ORDER_BUILT_IN_FIRST =
      " ORDER BY CASE builtin_code WHEN 'ADMIN' THEN 0 WHEN 'USER' THEN 1 ELSE 2 END, lower(name)";

  private final JdbcClient jdbc;

  public RoleRepository(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  /** Creates the Admin and User roles of a new workspace and returns the Admin role id. */
  public UUID seedBuiltInRoles(UUID workspace) {
    UUID admin =
        insertRole(workspace, "ADMIN", "Admin", "Full access, including members and roles.");
    UUID user =
        insertRole(
            workspace, "USER", "User", "Read-only access to analytics and the posts behind them.");
    replacePermissions(user, PermissionPolicy.USER_DEFAULTS);
    return admin;
  }

  public List<RoleRow> rolesOf(UUID workspace) {
    return jdbc.sql(ROLE_COLUMNS + " WHERE workspace_id=:workspace" + ORDER_BUILT_IN_FIRST)
        .param("workspace", workspace)
        .query(RoleRepository::role)
        .list();
  }

  public Optional<RoleRow> find(UUID workspace, UUID id) {
    return jdbc.sql(ROLE_COLUMNS + " WHERE workspace_id=:workspace AND id=:id")
        .param("workspace", workspace)
        .param("id", id)
        .query(RoleRepository::role)
        .optional();
  }

  public UUID builtInRoleId(UUID workspace, RoleKind kind) {
    return jdbc.sql(
            "SELECT id FROM app.workspace_role WHERE workspace_id=:workspace"
                + " AND builtin_code=:code")
        .param("workspace", workspace)
        .param("code", kind.name())
        .query(UUID.class)
        .single();
  }

  public Map<UUID, Integer> memberCounts(UUID workspace) {
    var counts = new HashMap<UUID, Integer>();
    jdbc.sql(
            """
            SELECT r.id, COUNT(m.id) FROM app.workspace_role r
            LEFT JOIN app.workspace_membership m ON m.role_id=r.id
            WHERE r.workspace_id=:workspace GROUP BY r.id
            """)
        .param("workspace", workspace)
        .query((rs, n) -> Map.entry(rs.getObject(1, UUID.class), rs.getInt(2)))
        .list()
        .forEach(entry -> counts.put(entry.getKey(), entry.getValue()));
    return counts;
  }

  public Map<UUID, Set<Permission>> permissionsByRole(UUID workspace) {
    var result = new HashMap<UUID, Set<Permission>>();
    jdbc.sql(
            """
            SELECT p.role_id, p.permission_code FROM app.workspace_role_permission p
            JOIN app.workspace_role r ON r.id=p.role_id WHERE r.workspace_id=:workspace
            """)
        .param("workspace", workspace)
        .query((rs, n) -> Map.entry(rs.getObject(1, UUID.class), rs.getString(2)))
        .list()
        .forEach(
            entry ->
                Permission.find(entry.getValue())
                    .ifPresent(
                        permission ->
                            result
                                .computeIfAbsent(
                                    entry.getKey(), key -> EnumSet.noneOf(Permission.class))
                                .add(permission)));
    return result;
  }

  public long customRoleCount(UUID workspace) {
    return jdbc.sql(
            "SELECT COUNT(*) FROM app.workspace_role WHERE workspace_id=:workspace"
                + " AND builtin_code IS NULL")
        .param("workspace", workspace)
        .query(Long.class)
        .single();
  }

  /** Case-insensitive; {@code except} is the role being renamed, or null for a new role. */
  public boolean isNameTaken(UUID workspace, String name, UUID except) {
    return jdbc.sql(
                "SELECT COUNT(*) FROM app.workspace_role WHERE workspace_id=:workspace"
                    + " AND lower(name)=lower(:name) AND id<>:except")
            .param("workspace", workspace)
            .param("name", name)
            .param("except", except == null ? new UUID(0, 0) : except)
            .query(Long.class)
            .single()
        > 0;
  }

  public UUID insertCustomRole(UUID workspace, String name, String description) {
    return insertRole(workspace, null, name, description);
  }

  public void updateDetails(UUID role, String name, String description) {
    jdbc.sql("UPDATE app.workspace_role SET name=:name, description=:description WHERE id=:id")
        .param("id", role)
        .param("name", name)
        .param("description", description)
        .update();
  }

  public void replacePermissions(UUID role, Set<Permission> permissions) {
    jdbc.sql("DELETE FROM app.workspace_role_permission WHERE role_id=:id")
        .param("id", role)
        .update();
    permissions.forEach(
        permission ->
            jdbc.sql(
                    "INSERT INTO app.workspace_role_permission(role_id,permission_code)"
                        + " VALUES(:id,:code)")
                .param("id", role)
                .param("code", permission.code())
                .update());
  }

  /** Moves everyone and every open invitation from one role to another. */
  public void reassign(UUID from, UUID to) {
    jdbc.sql("UPDATE app.workspace_membership SET role_id=:to WHERE role_id=:from")
        .param("from", from)
        .param("to", to)
        .update();
    jdbc.sql("UPDATE app.workspace_invitation SET role_id=:to WHERE role_id=:from")
        .param("from", from)
        .param("to", to)
        .update();
  }

  public void delete(UUID role) {
    jdbc.sql("DELETE FROM app.workspace_role_permission WHERE role_id=:id")
        .param("id", role)
        .update();
    jdbc.sql("DELETE FROM app.workspace_role WHERE id=:id").param("id", role).update();
  }

  private UUID insertRole(UUID workspace, String builtinCode, String name, String description) {
    UUID id = UUID.randomUUID();
    jdbc.sql(
            """
            INSERT INTO app.workspace_role(id,workspace_id,builtin_code,name,description)
            VALUES(:id,:workspace,:code,:name,:description)
            """)
        .param("id", id)
        .param("workspace", workspace)
        .param("code", builtinCode)
        .param("name", name)
        .param("description", description)
        .update();
    return id;
  }

  private static RoleRow role(java.sql.ResultSet rs, int row) throws java.sql.SQLException {
    return new RoleRow(
        rs.getObject(1, UUID.class),
        rs.getObject(2, UUID.class),
        rs.getString(3),
        rs.getString(4),
        rs.getString(5));
  }
}
