package vn.blueskypulse.backend.modules.permission.repository;

import java.util.EnumSet;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import vn.blueskypulse.backend.modules.permission.service.Permission;
import vn.blueskypulse.backend.modules.permission.service.RoleKind;

@Repository
public class MembershipRepository {
  public record Membership(
      UUID id, UUID workspaceId, UUID roleId, String roleName, RoleKind kind) {}

  private final JdbcClient jdbc;

  public MembershipRepository(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  public Optional<Membership> membership(UUID user) {
    return jdbc.sql(
            """
            SELECT m.id, m.workspace_id, r.id, r.name, r.builtin_code
            FROM app.workspace_membership m JOIN app.workspace_role r ON r.id=m.role_id
            WHERE m.user_id=:user
            """)
        .param("user", user)
        .query(
            (rs, n) ->
                new Membership(
                    rs.getObject(1, UUID.class),
                    rs.getObject(2, UUID.class),
                    rs.getObject(3, UUID.class),
                    rs.getString(4),
                    RoleKind.ofBuiltinCode(rs.getString(5))))
        .optional();
  }

  /** Stored permission rows of a role; codes this build does not know are ignored. */
  public Set<Permission> rolePermissions(UUID role) {
    var result = EnumSet.noneOf(Permission.class);
    jdbc.sql("SELECT permission_code FROM app.workspace_role_permission WHERE role_id=:id")
        .param("id", role)
        .query(String.class)
        .list()
        .forEach(code -> Permission.find(code).ifPresent(result::add));
    return result;
  }
}
