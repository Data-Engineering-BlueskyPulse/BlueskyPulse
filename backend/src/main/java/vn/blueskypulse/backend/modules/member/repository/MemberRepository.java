package vn.blueskypulse.backend.modules.member.repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import vn.blueskypulse.backend.modules.permission.service.RoleKind;

@Repository
public class MemberRepository {
  public record Member(
      UUID membershipId,
      UUID userId,
      String email,
      String displayName,
      UUID roleId,
      String roleName,
      RoleKind kind) {}

  private static final String MEMBER_COLUMNS =
      """
      SELECT m.id, u.id, u.email, u.display_name, r.id, r.name, r.builtin_code
      FROM app.workspace_membership m
      JOIN app.user_account u ON u.id=m.user_id
      JOIN app.workspace_role r ON r.id=m.role_id
      """;
  private static final String ORDER_ADMINS_FIRST =
      " ORDER BY CASE r.builtin_code WHEN 'ADMIN' THEN 0 WHEN 'USER' THEN 1 ELSE 2 END, u.email";

  private final JdbcClient jdbc;

  public MemberRepository(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  /** Serialises member, role and invitation changes of one workspace until the transaction ends. */
  public void lockWorkspace(UUID workspace) {
    jdbc.sql("SELECT id FROM app.workspace WHERE id=:id FOR UPDATE")
        .param("id", workspace)
        .query(UUID.class)
        .single();
  }

  public List<Member> membersOf(UUID workspace) {
    return jdbc.sql(MEMBER_COLUMNS + " WHERE m.workspace_id=:workspace" + ORDER_ADMINS_FIRST)
        .param("workspace", workspace)
        .query(MemberRepository::member)
        .list();
  }

  public List<Member> membersOfRole(UUID role) {
    return jdbc.sql(MEMBER_COLUMNS + " WHERE m.role_id=:role" + ORDER_ADMINS_FIRST)
        .param("role", role)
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

  public long countMembersOf(UUID workspace, Collection<UUID> membershipIds) {
    if (membershipIds.isEmpty()) return 0;
    return jdbc.sql(
            "SELECT COUNT(*) FROM app.workspace_membership WHERE workspace_id=:workspace"
                + " AND id IN (:ids)")
        .param("workspace", workspace)
        .param("ids", membershipIds)
        .query(Long.class)
        .single();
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
            """
            SELECT COUNT(*) FROM app.workspace_membership m
            JOIN app.workspace_role r ON r.id=m.role_id
            WHERE m.workspace_id=:workspace AND r.builtin_code='ADMIN'
            """)
        .param("workspace", workspace)
        .query(Long.class)
        .single();
  }

  public void addMember(UUID user, UUID workspace, UUID roleId) {
    jdbc.sql(
            """
            INSERT INTO app.workspace_membership(id,user_id,workspace_id,role_id)
            VALUES(:id,:user,:workspace,:role)
            """)
        .param("id", UUID.randomUUID())
        .param("user", user)
        .param("workspace", workspace)
        .param("role", roleId)
        .update();
  }

  public void moveToRole(Collection<UUID> membershipIds, UUID roleId) {
    membershipIds.forEach(
        id ->
            jdbc.sql("UPDATE app.workspace_membership SET role_id=:role WHERE id=:id")
                .param("id", id)
                .param("role", roleId)
                .update());
  }

  public void deleteMember(UUID membershipId) {
    // Override rows are no longer read, but their foreign key still points at the membership.
    jdbc.sql("DELETE FROM app.permission_override WHERE membership_id=:id")
        .param("id", membershipId)
        .update();
    jdbc.sql("DELETE FROM app.workspace_membership WHERE id=:id")
        .param("id", membershipId)
        .update();
  }

  private static Member member(java.sql.ResultSet rs, int row) throws java.sql.SQLException {
    return new Member(
        rs.getObject(1, UUID.class),
        rs.getObject(2, UUID.class),
        rs.getString(3),
        rs.getString(4),
        rs.getObject(5, UUID.class),
        rs.getString(6),
        RoleKind.ofBuiltinCode(rs.getString(7)));
  }
}
