package vn.blueskypulse.backend.modules.permission.service;

import static org.assertj.core.api.Assertions.*;
import static vn.blueskypulse.backend.modules.permission.service.Permission.*;
import static vn.blueskypulse.backend.modules.permission.service.PermissionPolicy.*;

import java.util.*;
import org.junit.jupiter.api.Test;

class PermissionPolicyTest {
  final PermissionPolicy policy = new PermissionPolicy();

  @Test
  void defaultsAndAdminOverrides() {
    assertThat(policy.effective(Role.ADMIN, Map.of(WORKSPACE_READ, OverrideEffect.DENY)))
        .hasSize(16);
    assertThat(policy.effective(Role.USER, Map.of()))
        .containsExactlyInAnyOrder(
            ANALYTICS_READ,
            EVIDENCE_READ,
            WORKSPACE_READ,
            TOPICS_READ,
            HASHTAGS_READ,
            WATCHLISTS_READ);
  }

  @Test
  void userCannotGrantPrivilegeAndManageNeedsRead() {
    var p =
        policy.effective(
            Role.USER,
            Map.of(
                PERMISSIONS_READ,
                OverrideEffect.ALLOW,
                PERMISSIONS_MANAGE,
                OverrideEffect.ALLOW,
                TOPICS_MANAGE,
                OverrideEffect.ALLOW,
                TOPICS_READ,
                OverrideEffect.DENY,
                WORKSPACE_UPDATE,
                OverrideEffect.ALLOW));
    assertThat(p)
        .contains(WORKSPACE_UPDATE)
        .doesNotContain(PERMISSIONS_READ, PERMISSIONS_MANAGE, TOPICS_MANAGE, TOPICS_READ);
  }

  @Test
  void userNeverHoldsAdminOnlyActionsEvenWhenAllowed() {
    var allowAll = new EnumMap<Permission, OverrideEffect>(Permission.class);
    for (var permission : Permission.values()) allowAll.put(permission, OverrideEffect.ALLOW);
    assertThat(policy.effective(Role.USER, allowAll)).doesNotContainAnyElementsOf(ADMIN_ONLY);
    assertThat(policy.isOverridable(MEMBERS_INVITE)).isFalse();
    assertThat(policy.isOverridable(EVIDENCE_READ)).isTrue();
    assertThat(Arrays.stream(Permission.values()).filter(policy::isOverridable)).hasSize(10);
  }

  @Test
  void everyDependentActionDropsWithoutItsRead() {
    REQUIRED_READ.forEach(
        (action, read) -> {
          if (!policy.isOverridable(action)) return;
          var effective =
              policy.effective(
                  Role.USER, Map.of(action, OverrideEffect.ALLOW, read, OverrideEffect.DENY));
          assertThat(effective).as(action.code()).doesNotContain(action);
        });
  }
}
