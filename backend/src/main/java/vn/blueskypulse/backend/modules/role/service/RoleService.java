package vn.blueskypulse.backend.modules.role.service;

import java.util.Arrays;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.common.exception.Input;
import vn.blueskypulse.backend.modules.member.repository.MemberRepository;
import vn.blueskypulse.backend.modules.member.service.ResourceIds;
import vn.blueskypulse.backend.modules.member.service.WorkspaceLock;
import vn.blueskypulse.backend.modules.permission.repository.MembershipRepository;
import vn.blueskypulse.backend.modules.permission.service.Permission;
import vn.blueskypulse.backend.modules.permission.service.PermissionPolicy;
import vn.blueskypulse.backend.modules.permission.service.RoleKind;
import vn.blueskypulse.backend.modules.permission.service.WorkspaceAccess;
import vn.blueskypulse.backend.modules.role.dto.RoleDtos.ActionInfo;
import vn.blueskypulse.backend.modules.role.dto.RoleDtos.AssignedUser;
import vn.blueskypulse.backend.modules.role.dto.RoleDtos.RoleDetail;
import vn.blueskypulse.backend.modules.role.dto.RoleDtos.RoleList;
import vn.blueskypulse.backend.modules.role.dto.RoleDtos.RoleSummary;
import vn.blueskypulse.backend.modules.role.dto.RoleDtos.RoleWrite;
import vn.blueskypulse.backend.modules.role.repository.RoleRepository;
import vn.blueskypulse.backend.modules.role.repository.RoleRepository.RoleRow;

@Service
public class RoleService {
  static final int CUSTOM_ROLE_LIMIT = 20;

  private final RoleRepository roles;
  private final MemberRepository members;
  private final MembershipRepository memberships;
  private final WorkspaceAccess access;
  private final WorkspaceLock lock;
  private final PermissionPolicy policy;
  private final TransactionTemplate transaction;

  public RoleService(
      RoleRepository roles,
      MemberRepository members,
      MembershipRepository memberships,
      WorkspaceAccess access,
      WorkspaceLock lock,
      PermissionPolicy policy,
      TransactionTemplate transaction) {
    this.roles = roles;
    this.members = members;
    this.memberships = memberships;
    this.access = access;
    this.lock = lock;
    this.policy = policy;
    this.transaction = transaction;
  }

  public RoleList list(UUID actor) {
    UUID workspace = access.require(actor, Permission.PERMISSIONS_READ).id();
    var counts = roles.memberCounts(workspace);
    var stored = roles.permissionsByRole(workspace);
    List<RoleSummary> summaries =
        roles.rolesOf(workspace).stream()
            .map(
                role ->
                    new RoleSummary(
                        role.id(),
                        role.kind(),
                        role.name(),
                        role.description(),
                        counts.getOrDefault(role.id(), 0),
                        policy
                            .effective(role.kind(), stored.getOrDefault(role.id(), Set.of()))
                            .size()))
            .toList();
    List<ActionInfo> actions =
        Arrays.stream(Permission.values())
            .map(
                permission ->
                    new ActionInfo(
                        permission.code(),
                        policy.isAssignable(permission),
                        requiredReadCode(permission),
                        !PermissionPolicy.ACTIONS_WITHOUT_FEATURE.contains(permission)))
            .toList();
    return new RoleList(summaries, actions);
  }

  public RoleDetail detail(UUID actor, String roleId) {
    UUID id = ResourceIds.parseOrNotFound(roleId, roleNotFound());
    UUID workspace = access.require(actor, Permission.PERMISSIONS_READ).id();
    return detail(requireRole(workspace, id));
  }

  public RoleDetail create(UUID actor, RoleWrite write) {
    String name = Input.text("name", write.name(), 1, 40);
    String description = Input.text("description", orEmpty(write.description()), 0, 300);
    Set<Permission> permissions = parseAssignable(orEmpty(write.permissions()));
    return transaction.execute(
        status -> {
          UUID workspace = lock.lockWorkspaceOf(actor, Permission.PERMISSIONS_MANAGE);
          requireFreeName(workspace, name, null);
          if (roles.customRoleCount(workspace) >= CUSTOM_ROLE_LIMIT)
            throw new ApiException(
                409,
                "ROLE_LIMIT",
                "A workspace can have at most " + CUSTOM_ROLE_LIMIT + " custom roles.");
          UUID id = roles.insertCustomRole(workspace, name, description);
          roles.replacePermissions(id, permissions);
          RoleRow created = requireRole(workspace, id);
          if (write.member_ids() != null) assignMembers(actor, workspace, created, write);
          requireAnAdmin(workspace);
          return detail(created);
        });
  }

  public RoleDetail update(UUID actor, String roleId, RoleWrite write) {
    UUID id = ResourceIds.parseOrNotFound(roleId, roleNotFound());
    return transaction.execute(
        status -> {
          UUID workspace = lock.lockWorkspaceOf(actor, Permission.PERMISSIONS_MANAGE);
          RoleRow role = requireRole(workspace, id);
          switch (role.kind()) {
            case ADMIN -> {
              requireDetailsUnchanged(role, write);
              requireAdminPermissionsUnchanged(write);
            }
            case USER -> {
              requireDetailsUnchanged(role, write);
              replacePermissionsIfSent(id, write);
            }
            case CUSTOM -> {
              String name =
                  write.name() == null ? role.name() : Input.text("name", write.name(), 1, 40);
              String description =
                  write.description() == null
                      ? role.description()
                      : Input.text("description", write.description(), 0, 300);
              requireFreeName(workspace, name, id);
              roles.updateDetails(id, name, description);
              replacePermissionsIfSent(id, write);
            }
          }
          if (write.member_ids() != null) assignMembers(actor, workspace, role, write);
          requireAnAdmin(workspace);
          return detail(requireRole(workspace, id));
        });
  }

  /** Members and open invitations of a deleted role move to the built-in User role. */
  public void delete(UUID actor, String roleId) {
    UUID id = ResourceIds.parseOrNotFound(roleId, roleNotFound());
    transaction.executeWithoutResult(
        status -> {
          UUID workspace = lock.lockWorkspaceOf(actor, Permission.PERMISSIONS_MANAGE);
          RoleRow role = requireRole(workspace, id);
          if (role.kind() != RoleKind.CUSTOM) throw builtIn("Default roles cannot be deleted.");
          roles.reassign(id, roles.builtInRoleId(workspace, RoleKind.USER));
          roles.delete(id);
        });
  }

  private RoleDetail detail(RoleRow role) {
    Set<Permission> effective =
        policy.effective(role.kind(), memberships.rolePermissions(role.id()));
    List<AssignedUser> assigned =
        members.membersOfRole(role.id()).stream()
            .map(
                member ->
                    new AssignedUser(
                        member.membershipId(),
                        member.userId(),
                        member.email(),
                        member.displayName()))
            .toList();
    return new RoleDetail(
        role.id(),
        role.kind(),
        role.name(),
        role.description(),
        effective.stream().map(Permission::code).toList(),
        role.kind() == RoleKind.USER
            ? PermissionPolicy.USER_DEFAULTS.stream().map(Permission::code).toList()
            : null,
        assigned,
        role.kind() == RoleKind.CUSTOM,
        role.kind() != RoleKind.ADMIN,
        role.kind() == RoleKind.CUSTOM);
  }

  /**
   * {@code member_ids} is the full list of people in the role. People added move here from their
   * current role; people left out move to User, which cannot itself lose people this way.
   */
  private void assignMembers(UUID actor, UUID workspace, RoleRow role, RoleWrite write) {
    Set<UUID> desired = parseMemberIds(write.member_ids());
    if (members.countMembersOf(workspace, desired) != desired.size())
      throw memberIdsInvalid("Choose members of this workspace.");
    Set<UUID> current = new LinkedHashSet<>();
    members.membersOfRole(role.id()).forEach(member -> current.add(member.membershipId()));
    Set<UUID> added = new LinkedHashSet<>(desired);
    added.removeAll(current);
    Set<UUID> removed = new LinkedHashSet<>(current);
    removed.removeAll(desired);
    if (added.isEmpty() && removed.isEmpty()) return;
    access.require(actor, workspace, Permission.MEMBERS_ASSIGN_ROLE);
    if (!removed.isEmpty() && role.kind() == RoleKind.USER)
      throw memberIdsInvalid("Assign these people to another role instead.");
    members.moveToRole(added, role.id());
    members.moveToRole(removed, roles.builtInRoleId(workspace, RoleKind.USER));
  }

  private Set<UUID> parseMemberIds(List<String> ids) {
    var result = new LinkedHashSet<UUID>();
    for (String id : ids) {
      try {
        result.add(UUID.fromString(id));
      } catch (IllegalArgumentException | NullPointerException e) {
        throw memberIdsInvalid("Choose members of this workspace.");
      }
    }
    return result;
  }

  private void replacePermissionsIfSent(UUID role, RoleWrite write) {
    if (write.permissions() != null)
      roles.replacePermissions(role, parseAssignable(write.permissions()));
  }

  private void requireAdminPermissionsUnchanged(RoleWrite write) {
    if (write.permissions() == null) return;
    var sent = EnumSet.noneOf(Permission.class);
    for (String code : write.permissions())
      sent.add(
          Permission.find(code)
              .orElseThrow(() -> invalid(Map.of(String.valueOf(code), "Unknown action."))));
    if (!sent.equals(EnumSet.copyOf(policy.adminPermissions())))
      throw builtIn("The Admin role always has every permission.");
  }

  private void requireDetailsUnchanged(RoleRow role, RoleWrite write) {
    boolean nameChanged =
        write.name() != null && !Input.text("name", write.name(), 1, 40).equals(role.name());
    boolean descriptionChanged =
        write.description() != null
            && !Input.text("description", write.description(), 0, 300).equals(role.description());
    if (nameChanged || descriptionChanged)
      throw builtIn("The name and description of a default role cannot be changed.");
  }

  /** Unknown codes, Admin-only actions and management without its read action are rejected. */
  private Set<Permission> parseAssignable(List<String> codes) {
    var errors = new LinkedHashMap<String, String>();
    var result = EnumSet.noneOf(Permission.class);
    for (String code : codes) {
      Permission permission = code == null ? null : Permission.find(code).orElse(null);
      if (permission == null) errors.put(String.valueOf(code), "Unknown action.");
      else if (!policy.isAssignable(permission))
        errors.put(code, "Only the Admin role has this action.");
      else result.add(permission);
    }
    for (Permission permission : result) {
      Permission read = PermissionPolicy.REQUIRED_READ.get(permission);
      if (read != null && !result.contains(read))
        errors.put(permission.code(), "Also enable " + read.code() + ".");
    }
    if (!errors.isEmpty()) throw invalid(errors);
    return result;
  }

  private void requireFreeName(UUID workspace, String name, UUID except) {
    if (roles.isNameTaken(workspace, name, except))
      throw new ApiException(
          409,
          "ROLE_NAME_EXISTS",
          "A role with this name already exists.",
          Map.of("name", "Choose a different name."));
  }

  private void requireAnAdmin(UUID workspace) {
    if (members.adminCount(workspace) < 1)
      throw new ApiException(409, "LAST_ADMIN", "A workspace must keep at least one Admin.");
  }

  private RoleRow requireRole(UUID workspace, UUID id) {
    return roles.find(workspace, id).orElseThrow(RoleService::roleNotFound);
  }

  private static String requiredReadCode(Permission permission) {
    Permission read = PermissionPolicy.REQUIRED_READ.get(permission);
    return read == null ? null : read.code();
  }

  private static <T> List<T> orEmpty(List<T> list) {
    return list == null ? List.of() : list;
  }

  private static String orEmpty(String value) {
    return value == null ? "" : value;
  }

  private static ApiException invalid(Map<String, String> fields) {
    return new ApiException(400, "VALIDATION_ERROR", "Please check the permissions.", fields);
  }

  private static ApiException memberIdsInvalid(String message) {
    return new ApiException(
        400, "VALIDATION_ERROR", "Please check the assigned users.", Map.of("member_ids", message));
  }

  private static ApiException builtIn(String message) {
    return new ApiException(409, "BUILT_IN_ROLE", message);
  }

  private static ApiException roleNotFound() {
    return new ApiException(404, "ROLE_NOT_FOUND", "This role was not found.");
  }
}
