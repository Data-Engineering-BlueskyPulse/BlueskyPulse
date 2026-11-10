package vn.blueskypulse.backend.modules.permission.service;

import java.util.Collections;
import java.util.EnumSet;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Component;

@Component
public class PermissionPolicy {
  /** Granted only through the built-in Admin role; no other role can hold them. */
  public static final Set<Permission> ADMIN_ONLY =
      Collections.unmodifiableSet(
          EnumSet.of(
              Permission.PERMISSIONS_READ,
              Permission.PERMISSIONS_MANAGE,
              Permission.MEMBERS_READ,
              Permission.MEMBERS_INVITE,
              Permission.MEMBERS_REMOVE,
              Permission.MEMBERS_ASSIGN_ROLE));

  /** An action on the left is effective only while the read action on the right is. */
  public static final Map<Permission, Permission> REQUIRED_READ =
      Map.of(
          Permission.WORKSPACE_UPDATE, Permission.WORKSPACE_READ,
          Permission.TOPICS_MANAGE, Permission.TOPICS_READ,
          Permission.HASHTAGS_MANAGE, Permission.HASHTAGS_READ,
          Permission.WATCHLISTS_MANAGE, Permission.WATCHLISTS_READ,
          Permission.PERMISSIONS_MANAGE, Permission.PERMISSIONS_READ,
          Permission.MEMBERS_INVITE, Permission.MEMBERS_READ,
          Permission.MEMBERS_REMOVE, Permission.MEMBERS_READ,
          Permission.MEMBERS_ASSIGN_ROLE, Permission.MEMBERS_READ);

  /** What a new workspace's User role starts with, and what Reset to Default restores. */
  public static final Set<Permission> USER_DEFAULTS =
      Collections.unmodifiableSet(
          EnumSet.of(
              Permission.ANALYTICS_READ,
              Permission.EVIDENCE_READ,
              Permission.WORKSPACE_READ,
              Permission.TOPICS_READ,
              Permission.HASHTAGS_READ,
              Permission.WATCHLISTS_READ));

  /** Actions defined in the policy whose management feature does not exist yet. */
  public static final Set<Permission> ACTIONS_WITHOUT_FEATURE =
      Collections.unmodifiableSet(
          EnumSet.of(
              Permission.TOPICS_MANAGE, Permission.HASHTAGS_MANAGE, Permission.WATCHLISTS_MANAGE));

  public Set<Permission> adminPermissions() {
    return Collections.unmodifiableSet(EnumSet.allOf(Permission.class));
  }

  /** Whether a User or custom role may hold the action. */
  public boolean isAssignable(Permission permission) {
    return !ADMIN_ONLY.contains(permission);
  }

  /** Drops Admin-only actions and management actions whose read action is missing. */
  public Set<Permission> normalise(Set<Permission> stored) {
    var result = EnumSet.noneOf(Permission.class);
    result.addAll(stored);
    result.removeAll(ADMIN_ONLY);
    REQUIRED_READ.forEach(
        (action, read) -> {
          if (!result.contains(read)) result.remove(action);
        });
    return Collections.unmodifiableSet(result);
  }

  public Set<Permission> effective(RoleKind kind, Set<Permission> stored) {
    return kind == RoleKind.ADMIN ? adminPermissions() : normalise(stored);
  }
}
