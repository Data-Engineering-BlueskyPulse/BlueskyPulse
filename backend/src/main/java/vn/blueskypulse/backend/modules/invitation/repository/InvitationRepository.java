package vn.blueskypulse.backend.modules.invitation.repository;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import vn.blueskypulse.backend.modules.invitation.dto.InvitationDtos.InvitationDto;
import vn.blueskypulse.backend.modules.invitation.dto.InvitationDtos.ReceivedInvitation;

@Repository
public class InvitationRepository {
  public record PendingInvitation(
      UUID id, UUID workspaceId, UUID roleId, String codeHash, int failedAttempts) {}

  private static final String OPEN = "status='PENDING' AND expires_at > CURRENT_TIMESTAMP";

  private final JdbcClient jdbc;

  public InvitationRepository(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  public long openCount(UUID workspace) {
    return jdbc.sql(
            "SELECT COUNT(*) FROM app.workspace_invitation WHERE workspace_id=:workspace AND "
                + OPEN)
        .param("workspace", workspace)
        .query(Long.class)
        .single();
  }

  public boolean hasOpenInvitation(UUID workspace, String email) {
    return jdbc.sql(
                "SELECT COUNT(*) FROM app.workspace_invitation"
                    + " WHERE workspace_id=:workspace AND email=:email AND "
                    + OPEN)
            .param("workspace", workspace)
            .param("email", email)
            .query(Long.class)
            .single()
        > 0;
  }

  public UUID insert(
      UUID workspace,
      String email,
      UUID roleId,
      String codeHash,
      UUID invitedBy,
      OffsetDateTime expiresAt) {
    UUID id = UUID.randomUUID();
    jdbc.sql(
            """
            INSERT INTO app.workspace_invitation
              (id,workspace_id,email,role_id,code_hash,status,invited_by,expires_at)
            VALUES(:id,:workspace,:email,:role,:hash,'PENDING',:invitedBy,:expiresAt)
            """)
        .param("id", id)
        .param("workspace", workspace)
        .param("email", email)
        .param("role", roleId)
        .param("hash", codeHash)
        .param("invitedBy", invitedBy)
        .param("expiresAt", expiresAt)
        .update();
    return id;
  }

  public List<InvitationDto> openInvitationsOf(UUID workspace) {
    return jdbc.sql(
            """
            SELECT i.id, i.email,
                   CASE WHEN r.builtin_code IS NULL THEN 'CUSTOM' ELSE r.builtin_code END role,
                   r.id role_id, r.name role_name,
                   u.display_name invited_by_name, i.created_at, i.expires_at
            FROM app.workspace_invitation i
            JOIN app.user_account u ON u.id=i.invited_by
            JOIN app.workspace_role r ON r.id=i.role_id
            WHERE i.workspace_id=:workspace AND i.status='PENDING'
              AND i.expires_at > CURRENT_TIMESTAMP
            ORDER BY i.created_at DESC
            """)
        .param("workspace", workspace)
        .query(InvitationDto.class)
        .list();
  }

  public Optional<InvitationDto> openInvitation(UUID workspace, UUID id) {
    return openInvitationsOf(workspace).stream().filter(i -> i.id().equals(id)).findFirst();
  }

  public boolean revoke(UUID workspace, UUID id) {
    return jdbc.sql(
                "UPDATE app.workspace_invitation SET status='REVOKED',"
                    + " responded_at=CURRENT_TIMESTAMP"
                    + " WHERE id=:id AND workspace_id=:workspace AND "
                    + OPEN)
            .param("id", id)
            .param("workspace", workspace)
            .update()
        > 0;
  }

  public List<ReceivedInvitation> openInvitationsFor(String email) {
    return jdbc.sql(
            """
            SELECT i.id, w.name workspace_name, u.display_name invited_by_name,
                   CASE WHEN r.builtin_code IS NULL THEN 'CUSTOM' ELSE r.builtin_code END role,
                   r.name role_name, i.expires_at
            FROM app.workspace_invitation i
            JOIN app.workspace w ON w.id=i.workspace_id
            JOIN app.workspace_role r ON r.id=i.role_id
            JOIN app.user_account u ON u.id=i.invited_by
            WHERE i.email=:email AND i.status='PENDING' AND i.expires_at > CURRENT_TIMESTAMP
            ORDER BY i.created_at DESC
            """)
        .param("email", email)
        .query(ReceivedInvitation.class)
        .list();
  }

  /** Locks an open invitation addressed to this email until the transaction ends. */
  public Optional<PendingInvitation> lockOpenInvitation(UUID id, String email) {
    return jdbc.sql(
            "SELECT id, workspace_id, role_id, code_hash, failed_attempts"
                + " FROM app.workspace_invitation WHERE id=:id AND email=:email AND "
                + OPEN
                + " FOR UPDATE")
        .param("id", id)
        .param("email", email)
        .query(
            (rs, row) ->
                new PendingInvitation(
                    rs.getObject(1, UUID.class),
                    rs.getObject(2, UUID.class),
                    rs.getObject(3, UUID.class),
                    rs.getString(4),
                    rs.getInt(5)))
        .optional();
  }

  public void recordFailedAttempt(UUID id, boolean revoke) {
    jdbc.sql(
            """
            UPDATE app.workspace_invitation
            SET failed_attempts=failed_attempts+1,
                status=CASE WHEN :revoke THEN 'REVOKED' ELSE status END,
                responded_at=CASE WHEN :revoke THEN CURRENT_TIMESTAMP ELSE responded_at END
            WHERE id=:id
            """)
        .param("id", id)
        .param("revoke", revoke)
        .update();
  }

  public void close(UUID id, String status) {
    jdbc.sql(
            "UPDATE app.workspace_invitation SET status=:status, responded_at=CURRENT_TIMESTAMP"
                + " WHERE id=:id")
        .param("id", id)
        .param("status", status)
        .update();
  }
}
