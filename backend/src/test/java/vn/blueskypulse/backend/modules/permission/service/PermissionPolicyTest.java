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
        .hasSize(12);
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
}
