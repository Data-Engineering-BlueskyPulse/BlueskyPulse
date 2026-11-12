package vn.blueskypulse.backend.modules.invitation.service;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.common.exception.Input;
import vn.blueskypulse.backend.modules.invitation.dto.InvitationDtos.Created;
import vn.blueskypulse.backend.modules.invitation.dto.InvitationDtos.InvitationDto;
import vn.blueskypulse.backend.modules.invitation.dto.InvitationDtos.ReceivedInvitation;
import vn.blueskypulse.backend.modules.invitation.repository.InvitationRepository;
import vn.blueskypulse.backend.modules.member.repository.MemberRepository;
import vn.blueskypulse.backend.modules.member.service.ResourceIds;
import vn.blueskypulse.backend.modules.member.service.RoleReference;
import vn.blueskypulse.backend.modules.member.service.WorkspaceLock;
import vn.blueskypulse.backend.modules.permission.service.Permission;
import vn.blueskypulse.backend.modules.permission.service.WorkspaceAccess;
import vn.blueskypulse.backend.modules.role.repository.RoleRepository;

@Service
public class InvitationService {
  static final Duration VALIDITY = Duration.ofDays(7);
  static final int OPEN_LIMIT = 10;
  static final int MAX_FAILED_ATTEMPTS = 5;

  private enum AcceptOutcome {
    ACCEPTED,
    WRONG_CODE
  }

  private final InvitationRepository invitations;
  private final MemberRepository members;
  private final RoleRepository roles;
  private final WorkspaceAccess access;
  private final WorkspaceLock lock;
  private final InviteCodes codes;
  private final PasswordEncoder encoder;
  private final Input input;
  private final TransactionTemplate transaction;

  public InvitationService(
      InvitationRepository invitations,
      MemberRepository members,
      RoleRepository roles,
      WorkspaceAccess access,
      WorkspaceLock lock,
      InviteCodes codes,
      PasswordEncoder encoder,
      Input input,
      TransactionTemplate transaction) {
    this.invitations = invitations;
    this.members = members;
    this.roles = roles;
    this.access = access;
    this.lock = lock;
    this.codes = codes;
    this.encoder = encoder;
    this.input = input;
    this.transaction = transaction;
  }

  public Created create(UUID actor, String email, String roleId) {
    String invitee = input.email(email);
    String code = codes.generate();
    // Hash before taking the workspace lock: the hash is deliberately slow.
    String codeHash = encoder.encode(codes.canonical(code));
    OffsetDateTime expiresAt = OffsetDateTime.now(ZoneOffset.UTC).plus(VALIDITY);
    InvitationDto invitation =
        transaction.execute(
            status -> {
              UUID workspace = lock.lockWorkspaceOf(actor, Permission.MEMBERS_INVITE);
              UUID invitedRole = RoleReference.require(roles, workspace, roleId, "role_id").id();
              if (members.isMemberEmail(workspace, invitee))
                throw conflict("ALREADY_MEMBER", "This person is already a member.");
              if (invitations.hasOpenInvitation(workspace, invitee))
                throw conflict("INVITATION_EXISTS", "This email already has a pending invitation.");
              if (invitations.openCount(workspace) >= OPEN_LIMIT)
                throw conflict(
                    "INVITATION_LIMIT",
                    "A workspace can have at most "
                        + OPEN_LIMIT
                        + " pending invitations. Revoke one first.");
              UUID id =
                  invitations.insert(workspace, invitee, invitedRole, codeHash, actor, expiresAt);
              return invitations.openInvitation(workspace, id).orElseThrow();
            });
    return new Created(invitation, code);
  }

  public List<InvitationDto> openInvitations(UUID actor) {
    UUID workspace = access.require(actor, Permission.MEMBERS_READ).id();
    return invitations.openInvitationsOf(workspace);
  }

  public void revoke(UUID actor, String invitationId) {
    UUID id = ResourceIds.parseOrNotFound(invitationId, notFound());
    transaction.executeWithoutResult(
        status -> {
          UUID workspace = lock.lockWorkspaceOf(actor, Permission.MEMBERS_INVITE);
          if (!invitations.revoke(workspace, id)) throw notFound();
        });
  }

  public List<ReceivedInvitation> received(String email) {
    return invitations.openInvitationsFor(email);
  }

  public void accept(UUID user, String email, String invitationId, String code) {
    UUID id = ResourceIds.parseOrNotFound(invitationId, notFound());
    String canonicalCode = codes.canonical(code);
    AcceptOutcome outcome;
    try {
      outcome =
          transaction.execute(
              status -> {
                var invitation =
                    invitations
                        .lockOpenInvitation(id, email)
                        .orElseThrow(InvitationService::notFound);
                if (!encoder.matches(canonicalCode, invitation.codeHash())) {
                  boolean revoke = invitation.failedAttempts() + 1 >= MAX_FAILED_ATTEMPTS;
                  invitations.recordFailedAttempt(id, revoke);
                  return AcceptOutcome.WRONG_CODE;
                }
                if (access.membership(user).isPresent()) throw workspaceExists();
                members.addMember(user, invitation.workspaceId(), invitation.roleId());
                invitations.close(id, "ACCEPTED");
                return AcceptOutcome.ACCEPTED;
              });
    } catch (DuplicateKeyException e) {
      throw workspaceExists();
    }
    // Thrown after commit so the failed attempt is counted.
    if (outcome == AcceptOutcome.WRONG_CODE)
      throw new ApiException(
          400,
          "INVALID_INVITE_CODE",
          "The invitation code is not correct.",
          Map.of("code", "Check the code with the person who invited you."));
  }

  public void reject(String email, String invitationId) {
    UUID id = ResourceIds.parseOrNotFound(invitationId, notFound());
    transaction.executeWithoutResult(
        status -> {
          invitations.lockOpenInvitation(id, email).orElseThrow(InvitationService::notFound);
          invitations.close(id, "REJECTED");
        });
  }

  private static ApiException conflict(String code, String message) {
    return new ApiException(409, code, message);
  }

  private static ApiException workspaceExists() {
    return new ApiException(409, "WORKSPACE_EXISTS", "Each account can only have one workspace.");
  }

  private static ApiException notFound() {
    return new ApiException(404, "INVITATION_NOT_FOUND", "This invitation is no longer available.");
  }
}
