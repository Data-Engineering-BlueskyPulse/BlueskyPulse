package vn.blueskypulse.backend.modules.permission.repository;

import java.util.EnumMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import vn.blueskypulse.backend.modules.permission.service.Permission;
import vn.blueskypulse.backend.modules.permission.service.PermissionPolicy.OverrideEffect;
import vn.blueskypulse.backend.modules.permission.service.PermissionPolicy.Role;

@Repository
public class MembershipRepository {
  public record Membership(UUID id, UUID workspaceId, Role role) {}

  private final JdbcClient jdbc;

  public MembershipRepository(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  public Optional<Membership> membership(UUID user) {
    return jdbc.sql(
            "SELECT id, workspace_id, role FROM app.workspace_membership WHERE user_id=:user")
        .param("user", user)
        .query(
            (rs, n) ->
                new Membership(
                    rs.getObject(1, UUID.class),
                    rs.getObject(2, UUID.class),
                    Role.valueOf(rs.getString(3))))
        .optional();
  }

  public Map<Permission, OverrideEffect> overrides(UUID membership) {
    var result = new EnumMap<Permission, OverrideEffect>(Permission.class);
    jdbc.sql("SELECT permission_code, effect FROM app.permission_override WHERE membership_id=:id")
        .param("id", membership)
        .query(
            (rs, n) ->
                Map.entry(
                    Permission.fromCode(rs.getString(1)), OverrideEffect.valueOf(rs.getString(2))))
        .list()
        .forEach(entry -> result.put(entry.getKey(), entry.getValue()));
    return result;
  }
}
