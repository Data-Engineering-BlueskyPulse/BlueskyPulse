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

  private static final Map<Permission, Permission> REQUIRED_READ =
      Map.of(
          Permission.WORKSPACE_UPDATE, Permission.WORKSPACE_READ,
          Permission.TOPICS_MANAGE, Permission.TOPICS_READ,
          Permission.HASHTAGS_MANAGE, Permission.HASHTAGS_READ,
          Permission.WATCHLISTS_MANAGE, Permission.WATCHLISTS_READ);

  public Set<Permission> effective(Role role, Map<Permission, OverrideEffect> overrides) {
    if (role == Role.ADMIN) {
      return Collections.unmodifiableSet(EnumSet.allOf(Permission.class));
    }
    var result =
        EnumSet.of(
            Permission.ANALYTICS_READ,
            Permission.EVIDENCE_READ,
            Permission.WORKSPACE_READ,
            Permission.TOPICS_READ,
            Permission.HASHTAGS_READ,
            Permission.WATCHLISTS_READ);
    overrides.forEach(
        (permission, effect) -> {
          if (effect == OverrideEffect.ALLOW) result.add(permission);
          else result.remove(permission);
        });
    result.remove(Permission.PERMISSIONS_READ);
    result.remove(Permission.PERMISSIONS_MANAGE);
    REQUIRED_READ.forEach(
        (manage, read) -> {
          if (!result.contains(read)) result.remove(manage);
        });
    return Collections.unmodifiableSet(result);
  }
}
