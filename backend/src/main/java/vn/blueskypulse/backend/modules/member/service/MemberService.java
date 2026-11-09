package vn.blueskypulse.backend.modules.member.service;

import java.util.Arrays;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.member.dto.MemberDtos.ActionState;
import vn.blueskypulse.backend.modules.member.dto.MemberDtos.MemberDto;
import vn.blueskypulse.backend.modules.member.dto.MemberDtos.MemberPermissions;
import vn.blueskypulse.backend.modules.member.dto.MemberDtos.RoleAction;
import vn.blueskypulse.backend.modules.member.dto.MemberDtos.Roles;
import vn.blueskypulse.backend.modules.member.repository.MemberRepository;
import vn.blueskypulse.backend.modules.member.repository.MemberRepository.Member;
import vn.blueskypulse.backend.modules.permission.repository.MembershipRepository;
import vn.blueskypulse.backend.modules.permission.service.Permission;
import vn.blueskypulse.backend.modules.permission.service.PermissionPolicy;
import vn.blueskypulse.backend.modules.permission.service.PermissionPolicy.OverrideEffect;
import vn.blueskypulse.backend.modules.permission.service.PermissionPolicy.Role;
import vn.blueskypulse.backend.modules.permission.service.WorkspaceAccess;

@Service
public class MemberService {
  /** Actions defined in the policy whose management feature does not exist yet. */
  static final Set<Permission> ACTIONS_WITHOUT_FEATURE =
      EnumSet.of(
          Permission.TOPICS_MANAGE, Permission.HASHTAGS_MANAGE, Permission.WATCHLISTS_MANAGE);

  private static final String INHERIT = "INHERIT";

  private final MemberRepository members;
  private final MembershipRepository memberships;
  private final WorkspaceAccess access;
  private final WorkspaceLock lock;
  private final PermissionPolicy policy;
  private final TransactionTemplate transaction;

  public MemberService(
      MemberRepository members,
      MembershipRepository memberships,
      WorkspaceAccess access,
      WorkspaceLock lock,
      PermissionPolicy policy,
      TransactionTemplate transaction) {
    this.members = members;
    this.memberships = memberships;
    this.access = access;
    this.lock = lock;
    this.policy = policy;
    this.transaction = transaction;
  }

  public List<MemberDto> list(UUID actor) {
    UUID workspace = access.require(actor, Permission.MEMBERS_READ).id();
    return members.membersOf(workspace).stream().map(member -> toDto(member, actor)).toList();
  }

  public MemberDto changeRole(UUID actor, String membershipId, String role) {
    Role newRole = RoleInput.parse(role);
    UUID id = ResourceIds.parseOrNotFound(membershipId, memberNotFound());
    return transaction.execute(
        status -> {
          UUID workspace = lock.lockWorkspaceOf(actor, Permission.MEMBERS_ASSIGN_ROLE);
          Member member = requireMember(workspace, id);
          if (member.role() != newRole) {
            if (member.role() == Role.ADMIN) requireAnotherAdmin(workspace);
            // A role change starts from that role's defaults.
            members.deleteOverrides(id);
            members.updateRole(id, newRole);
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
          if (member.role() == Role.ADMIN) requireAnotherAdmin(workspace);
          members.deleteMember(id);
        });
  }

  public MemberPermissions permissions(UUID actor, String membershipId) {
    UUID id = ResourceIds.parseOrNotFound(membershipId, memberNotFound());
    UUID workspace = access.require(actor, Permission.PERMISSIONS_READ).id();
    return permissionsView(requireMember(workspace, id));
  }

  public MemberPermissions updatePermissions(
      UUID actor, String membershipId, Map<String, String> requested) {
    UUID id = ResourceIds.parseOrNotFound(membershipId, memberNotFound());
    Map<Permission, OverrideEffect> overrides = parseOverrides(requested);
    return transaction.execute(
        status -> {
          UUID workspace = lock.lockWorkspaceOf(actor, Permission.PERMISSIONS_MANAGE);
          Member member = requireMember(workspace, id);
          if (member.role() == Role.ADMIN)
            throw new ApiException(
                409,
                "TARGET_IS_ADMIN",
                "Admins always have every permission. Change the role to customise access.");
          members.replaceOverrides(id, overrides);
          return permissionsView(requireMember(workspace, id));
        });
  }

  public Roles roles(UUID actor) {
    access.require(actor, Permission.WORKSPACE_READ);
    Set<Permission> adminDefaults = policy.defaults(Role.ADMIN);
    Set<Permission> userDefaults = policy.defaults(Role.USER);
    return new Roles(
        Arrays.stream(Permission.values())
            .map(
                permission ->
                    new RoleAction(
                        permission.code(),
                        adminDefaults.contains(permission),
                        userDefaults.contains(permission),
                        policy.isOverridable(permission),
                        requiredReadCode(permission),
                        !ACTIONS_WITHOUT_FEATURE.contains(permission)))
            .toList());
  }

  private Map<Permission, OverrideEffect> parseOverrides(Map<String, String> requested) {
    if (requested == null) throw invalid(Map.of("overrides", "Send the overrides to save."));
    var overrides = new EnumMap<Permission, OverrideEffect>(Permission.class);
    var errors = new LinkedHashMap<String, String>();
    requested.forEach(
        (code, value) -> {
          Permission permission = permissionOrNull(code);
          if (permission == null) errors.put(code, "Unknown action.");
          else if (!policy.isOverridable(permission))
            errors.put(code, "Only the Admin role grants this action.");
          else if ("ALLOW".equals(value) || "DENY".equals(value))
            overrides.put(permission, OverrideEffect.valueOf(value));
          else if (!INHERIT.equals(value)) errors.put(code, "Use INHERIT, ALLOW or DENY.");
        });
    var effective = policy.effective(Role.USER, overrides);
    overrides.forEach(
        (permission, effect) -> {
          Permission read = PermissionPolicy.REQUIRED_READ.get(permission);
          if (effect == OverrideEffect.ALLOW && read != null && !effective.contains(read))
            errors.put(permission.code(), "Allow " + read.code() + " as well.");
        });
    if (!errors.isEmpty()) throw invalid(errors);
    return overrides;
  }

  private MemberPermissions permissionsView(Member member) {
    var overrides = memberships.overrides(member.membershipId());
    Set<Permission> defaults = policy.defaults(member.role());
    Set<Permission> effective = policy.effective(member.role(), overrides);
    boolean canOverride = member.role() == Role.USER;
    var actions =
        Arrays.stream(Permission.values())
            .map(
                permission ->
                    new ActionState(
                        permission.code(),
                        defaults.contains(permission),
                        overrides.containsKey(permission)
                            ? overrides.get(permission).name()
                            : INHERIT,
                        effective.contains(permission),
                        canOverride && policy.isOverridable(permission),
                        requiredReadCode(permission),
                        !ACTIONS_WITHOUT_FEATURE.contains(permission)))
            .toList();
    return new MemberPermissions(member.membershipId(), member.email(), member.role(), actions);
  }

  private void requireAnotherAdmin(UUID workspace) {
    if (members.adminCount(workspace) <= 1)
      throw new ApiException(409, "LAST_ADMIN", "A workspace must keep at least one Admin.");
  }

  private Member requireMember(UUID workspace, UUID id) {
    return members.memberOf(workspace, id).orElseThrow(MemberService::memberNotFound);
  }

  private static MemberDto toDto(Member member, UUID actor) {
    return new MemberDto(
        member.membershipId(),
        member.userId(),
        member.email(),
        member.displayName(),
        member.role(),
        member.userId().equals(actor),
        member.hasOverrides());
  }

  private static String requiredReadCode(Permission permission) {
    Permission read = PermissionPolicy.REQUIRED_READ.get(permission);
    return read == null ? null : read.code();
  }

  private static Permission permissionOrNull(String code) {
    try {
      return Permission.fromCode(code);
    } catch (IllegalArgumentException e) {
      return null;
    }
  }

  private static ApiException invalid(Map<String, String> fields) {
    return new ApiException(400, "VALIDATION_ERROR", "Please check the permissions.", fields);
  }

  static ApiException memberNotFound() {
    return new ApiException(404, "MEMBER_NOT_FOUND", "This member was not found.");
  }
}
