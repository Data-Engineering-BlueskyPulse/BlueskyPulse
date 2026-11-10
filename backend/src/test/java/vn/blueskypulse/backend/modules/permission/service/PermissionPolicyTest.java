package vn.blueskypulse.backend.modules.permission.service;

import static org.assertj.core.api.Assertions.*;
import static vn.blueskypulse.backend.modules.permission.service.Permission.*;
import static vn.blueskypulse.backend.modules.permission.service.PermissionPolicy.*;

import java.util.*;
import org.junit.jupiter.api.Test;

class PermissionPolicyTest {
  final PermissionPolicy policy = new PermissionPolicy();

  @Test
  void adminAlwaysHasEverythingWhateverIsStored() {
    assertThat(policy.effective(RoleKind.ADMIN, Set.of())).hasSize(16);
    assertThat(policy.effective(RoleKind.ADMIN, EnumSet.of(ANALYTICS_READ))).hasSize(16);
  }

  @Test
  void userAndCustomRolesGetOnlyWhatTheyStore() {
    assertThat(policy.effective(RoleKind.USER, USER_DEFAULTS))
        .containsExactlyInAnyOrder(
            ANALYTICS_READ,
            EVIDENCE_READ,
            WORKSPACE_READ,
            TOPICS_READ,
            HASHTAGS_READ,
            WATCHLISTS_READ);
    assertThat(policy.effective(RoleKind.CUSTOM, EnumSet.of(EVIDENCE_READ)))
        .containsExactly(EVIDENCE_READ);
    assertThat(policy.effective(RoleKind.CUSTOM, Set.of())).isEmpty();
  }

  @Test
  void nonAdminRolesNeverHoldAdminOnlyActionsEvenIfStored() {
    var everything = EnumSet.allOf(Permission.class);
    assertThat(policy.effective(RoleKind.CUSTOM, everything))
        .doesNotContainAnyElementsOf(ADMIN_ONLY)
        .hasSize(10);
    assertThat(policy.effective(RoleKind.USER, everything)).doesNotContainAnyElementsOf(ADMIN_ONLY);
  }

  @Test
  void assignableActionsAreExactlyTheNonAdminOnes() {
    assertThat(Arrays.stream(Permission.values()).filter(policy::isAssignable)).hasSize(10);
    assertThat(policy.isAssignable(MEMBERS_INVITE)).isFalse();
    assertThat(policy.isAssignable(PERMISSIONS_MANAGE)).isFalse();
    assertThat(policy.isAssignable(EVIDENCE_READ)).isTrue();
  }

  @Test
  void everyManagementActionDropsWithoutItsReadAction() {
    REQUIRED_READ.forEach(
        (action, read) -> {
          if (!policy.isAssignable(action)) return;
          var stored = EnumSet.allOf(Permission.class);
          stored.remove(read);
          assertThat(policy.effective(RoleKind.CUSTOM, stored))
              .as(action.code())
              .doesNotContain(action);
          assertThat(policy.effective(RoleKind.CUSTOM, EnumSet.of(read, action)))
              .as(action.code())
              .contains(action);
        });
  }

  @Test
  void aWorkspaceNeverLosesTheRulesThatProtectItsOwnAdministration() {
    assertThat(ACTIONS_WITHOUT_FEATURE)
        .containsExactlyInAnyOrder(TOPICS_MANAGE, HASHTAGS_MANAGE, WATCHLISTS_MANAGE);
    assertThat(USER_DEFAULTS).doesNotContainAnyElementsOf(ADMIN_ONLY);
  }
}
