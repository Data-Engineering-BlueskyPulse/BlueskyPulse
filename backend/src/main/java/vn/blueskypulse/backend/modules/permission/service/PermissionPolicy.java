package vn.blueskypulse.backend.modules.permission.service;

import java.util.Collections;
import java.util.EnumSet;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Component;

@Component
public class PermissionPolicy {
  public enum Role {
    ADMIN,
    USER
  }

  public enum OverrideEffect {
    ALLOW,
    DENY
  }

  /** Granted only through the Admin role; a User override can never add them. */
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

  private static final Set<Permission> USER_DEFAULTS =
      Collections.unmodifiableSet(
          EnumSet.of(
              Permission.ANALYTICS_READ,
              Permission.EVIDENCE_READ,
              Permission.WORKSPACE_READ,
              Permission.TOPICS_READ,
              Permission.HASHTAGS_READ,
              Permission.WATCHLISTS_READ));

  public Set<Permission> defaults(Role role) {
    return role == Role.ADMIN
        ? Collections.unmodifiableSet(EnumSet.allOf(Permission.class))
        : USER_DEFAULTS;
  }

  public boolean isOverridable(Permission permission) {
    return !ADMIN_ONLY.contains(permission);
  }

  public Set<Permission> effective(Role role, Map<Permission, OverrideEffect> overrides) {
    if (role == Role.ADMIN) {
      return defaults(Role.ADMIN);
    }
    var result = EnumSet.copyOf(USER_DEFAULTS);
    overrides.forEach(
        (permission, effect) -> {
          if (effect == OverrideEffect.ALLOW) result.add(permission);
          else result.remove(permission);
        });
    result.removeAll(ADMIN_ONLY);
    REQUIRED_READ.forEach(
        (action, read) -> {
          if (!result.contains(read)) result.remove(action);
        });
    return Collections.unmodifiableSet(result);
  }
}
