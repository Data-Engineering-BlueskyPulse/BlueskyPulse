package vn.blueskypulse.backend.modules.member.repository;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import vn.blueskypulse.backend.modules.permission.service.Permission;
import vn.blueskypulse.backend.modules.permission.service.PermissionPolicy.OverrideEffect;
import vn.blueskypulse.backend.modules.permission.service.PermissionPolicy.Role;

@Repository
public class MemberRepository {
  public record Member(
      UUID membershipId,
      UUID userId,
      String email,
      String displayName,
      Role role,
      boolean hasOverrides) {}

  private static final String MEMBER_COLUMNS =
      """
      SELECT m.id, u.id, u.email, u.display_name, m.role,
             EXISTS(SELECT 1 FROM app.permission_override o WHERE o.membership_id=m.id)
      FROM app.workspace_membership m JOIN app.user_account u ON u.id=m.user_id
      """;

  private final JdbcClient jdbc;

  public MemberRepository(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  /** Serialises member and invitation changes of one workspace until the transaction ends. */
  public void lockWorkspace(UUID workspace) {
    jdbc.sql("SELECT id FROM app.workspace WHERE id=:id FOR UPDATE")
        .param("id", workspace)
        .query(UUID.class)
        .single();
  }

  public List<Member> membersOf(UUID workspace) {
    return jdbc.sql(MEMBER_COLUMNS + " WHERE m.workspace_id=:workspace ORDER BY m.role, u.email")
        .param("workspace", workspace)
        .query(MemberRepository::member)
        .list();
  }

  public Optional<Member> memberOf(UUID workspace, UUID membershipId) {
    return jdbc.sql(MEMBER_COLUMNS + " WHERE m.workspace_id=:workspace AND m.id=:id")
        .param("workspace", workspace)
        .param("id", membershipId)
        .query(MemberRepository::member)
        .optional();
  }

  public boolean isMemberEmail(UUID workspace, String email) {
    return jdbc.sql(
                """
            SELECT COUNT(*) FROM app.workspace_membership m
            JOIN app.user_account u ON u.id=m.user_id
            WHERE m.workspace_id=:workspace AND u.email=:email
            """)
            .param("workspace", workspace)
            .param("email", email)
            .query(Long.class)
            .single()
        > 0;
  }

  public long adminCount(UUID workspace) {
    return jdbc.sql(
            "SELECT COUNT(*) FROM app.workspace_membership WHERE workspace_id=:workspace AND role='ADMIN'")
        .param("workspace", workspace)
        .query(Long.class)
        .single();
  }

  public void addMember(UUID user, UUID workspace, Role role) {
    jdbc.sql(
            """
            INSERT INTO app.workspace_membership(id,user_id,workspace_id,role)
            VALUES(:id,:user,:workspace,:role)
            """)
        .param("id", UUID.randomUUID())
        .param("user", user)
        .param("workspace", workspace)
        .param("role", role.name())
        .update();
  }

  public void updateRole(UUID membershipId, Role role) {
    jdbc.sql("UPDATE app.workspace_membership SET role=:role WHERE id=:id")
        .param("id", membershipId)
        .param("role", role.name())
        .update();
  }

  public void deleteMember(UUID membershipId) {
    deleteOverrides(membershipId);
    jdbc.sql("DELETE FROM app.workspace_membership WHERE id=:id")
        .param("id", membershipId)
        .update();
  }

  public void deleteOverrides(UUID membershipId) {
    jdbc.sql("DELETE FROM app.permission_override WHERE membership_id=:id")
        .param("id", membershipId)
        .update();
  }

  public void replaceOverrides(UUID membershipId, Map<Permission, OverrideEffect> overrides) {
    deleteOverrides(membershipId);
    overrides.forEach(
        (permission, effect) ->
            jdbc.sql(
                    """
                    INSERT INTO app.permission_override(membership_id,permission_code,effect)
                    VALUES(:id,:code,:effect)
                    """)
                .param("id", membershipId)
                .param("code", permission.code())
                .param("effect", effect.name())
                .update());
  }

  private static Member member(java.sql.ResultSet rs, int row) throws java.sql.SQLException {
    return new Member(
        rs.getObject(1, UUID.class),
        rs.getObject(2, UUID.class),
        rs.getString(3),
        rs.getString(4),
        Role.valueOf(rs.getString(5)),
        rs.getBoolean(6));
  }
}
