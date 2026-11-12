package vn.blueskypulse.backend.modules.member.service;

import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.member.dto.MemberDtos.MemberDto;
import vn.blueskypulse.backend.modules.member.repository.MemberRepository;
import vn.blueskypulse.backend.modules.member.repository.MemberRepository.Member;
import vn.blueskypulse.backend.modules.permission.service.Permission;
import vn.blueskypulse.backend.modules.permission.service.RoleKind;
import vn.blueskypulse.backend.modules.permission.service.WorkspaceAccess;
import vn.blueskypulse.backend.modules.role.repository.RoleRepository;
import vn.blueskypulse.backend.modules.role.repository.RoleRepository.RoleRow;

@Service
public class MemberService {
  private final MemberRepository members;
  private final RoleRepository roles;
  private final WorkspaceAccess access;
  private final WorkspaceLock lock;
  private final TransactionTemplate transaction;

  public MemberService(
      MemberRepository members,
      RoleRepository roles,
      WorkspaceAccess access,
      WorkspaceLock lock,
      TransactionTemplate transaction) {
    this.members = members;
    this.roles = roles;
    this.access = access;
    this.lock = lock;
    this.transaction = transaction;
  }

  public List<MemberDto> list(UUID actor) {
    UUID workspace = access.require(actor, Permission.MEMBERS_READ).id();
    return members.membersOf(workspace).stream().map(member -> toDto(member, actor)).toList();
  }

  public MemberDto changeRole(UUID actor, String membershipId, String roleId) {
    UUID id = ResourceIds.parseOrNotFound(membershipId, memberNotFound());
    return transaction.execute(
        status -> {
          UUID workspace = lock.lockWorkspaceOf(actor, Permission.MEMBERS_ASSIGN_ROLE);
          Member member = requireMember(workspace, id);
          RoleRow role = requireRoleInWorkspace(workspace, roleId);
          if (!member.roleId().equals(role.id())) {
            if (member.kind() == RoleKind.ADMIN && role.kind() != RoleKind.ADMIN)
              requireAnotherAdmin(workspace);
            members.moveToRole(List.of(id), role.id());
          }
          return toDto(requireMember(workspace, id), actor);
        });
  }

  public void remove(UUID actor, String membershipId) {
    UUID id = ResourceIds.parseOrNotFound(membershipId, memberNotFound());
    transaction.executeWithoutResult(
        status -> {
          UUID workspace = lock.lockWorkspaceOf(actor, Permission.MEMBERS_REMOVE);
          Member member = requireMember(workspace, id);
          if (member.userId().equals(actor))
            throw new ApiException(
                409, "CANNOT_REMOVE_SELF", "You cannot remove yourself from the workspace.");
          if (member.kind() == RoleKind.ADMIN) requireAnotherAdmin(workspace);
          members.deleteMember(id);
        });
  }

  private void requireAnotherAdmin(UUID workspace) {
    if (members.adminCount(workspace) <= 1)
      throw new ApiException(409, "LAST_ADMIN", "A workspace must keep at least one Admin.");
  }

  private Member requireMember(UUID workspace, UUID id) {
    return members.memberOf(workspace, id).orElseThrow(MemberService::memberNotFound);
  }

  /** A role id in a request body that is malformed or not in this workspace is a field error. */
  private RoleRow requireRoleInWorkspace(UUID workspace, String roleId) {
    return RoleReference.require(roles, workspace, roleId, "role_id");
  }

  private static MemberDto toDto(Member member, UUID actor) {
    return new MemberDto(
        member.membershipId(),
        member.userId(),
        member.email(),
        member.displayName(),
        member.kind(),
        member.roleId(),
        member.roleName(),
        member.userId().equals(actor));
  }

  static ApiException memberNotFound() {
    return new ApiException(404, "MEMBER_NOT_FOUND", "This member was not found.");
  }
}
