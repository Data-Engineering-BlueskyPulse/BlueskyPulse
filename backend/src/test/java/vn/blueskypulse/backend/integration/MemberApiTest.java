package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class MemberApiTest extends CollaborationTestSupport {
  @Test
  void adminListsMembersAndUsersCannot() throws Exception {
    var admin = admin();
    var user = join(admin, "USER");
    var members = admin.json(admin.call("GET", "/workspace/members", null, false));
    assertThat(members).hasSize(2);
    assertThat(members.findValuesAsText("role")).containsExactlyInAnyOrder("ADMIN", "USER");
    assertThat(members.findValues("is_self").stream().filter(v -> v.asBoolean())).hasSize(1);
    assertThat(user.browser().call("GET", "/workspace/members", null, false).statusCode())
        .isEqualTo(403);
    assertThat(me(user.browser()).get("workspace").get("effective_permissions").toString())
        .doesNotContain("members.");
    assertThat(new Browser().call("GET", "/workspace/members", null, false).statusCode())
        .isEqualTo(401);
  }

  @Test
  void membersOfAnotherWorkspaceAreNotFound() throws Exception {
    var admin = admin();
    var otherAdmin = admin();
    var stranger = join(otherAdmin, "USER");
    String strangerId = membershipIdOf(otherAdmin, stranger.email());
    assertThat(
            admin
                .call(
                    "PUT",
                    "/workspace/members/" + strangerId + "/role",
                    Map.of("role", "ADMIN"),
                    true)
                .statusCode())
        .isEqualTo(404);
    assertThat(admin.call("DELETE", "/workspace/members/" + strangerId, null, true).statusCode())
        .isEqualTo(404);
    assertThat(
            admin
                .call("GET", "/workspace/members/not-a-uuid/permissions", null, false)
                .statusCode())
        .isEqualTo(404);
  }

  @Test
  void roleChangeClearsOverridesAndTakesEffectNextRequest() throws Exception {
    var admin = admin();
    var user = join(admin, "USER");
    String id = membershipIdOf(admin, user.email());
    assertThat(
            admin
                .call(
                    "PUT",
                    "/workspace/members/" + id + "/permissions",
                    Map.of("overrides", Map.of("evidence.read", "DENY")),
                    true)
                .statusCode())
        .isEqualTo(200);
    var promoted =
        admin.call("PUT", "/workspace/members/" + id + "/role", Map.of("role", "ADMIN"), true);
    assertThat(promoted.statusCode()).isEqualTo(200);
    assertThat(admin.json(promoted).get("has_overrides").asBoolean()).isFalse();
    assertThat(me(user.browser()).get("workspace").get("effective_permissions")).hasSize(16);
    assertThat(
            admin
                .call("PUT", "/workspace/members/" + id + "/role", Map.of("role", "OWNER"), true)
                .statusCode())
        .isEqualTo(400);
  }

  @Test
  void lastAdminCannotBeDemotedAndSelfRemovalIsBlocked() throws Exception {
    var admin = admin();
    var adminEmail = me(admin).get("user").get("email").asText();
    String self = membershipIdOf(admin, adminEmail);
    var demote =
        admin.call("PUT", "/workspace/members/" + self + "/role", Map.of("role", "USER"), true);
    assertThat(demote.statusCode()).isEqualTo(409);
    assertThat(admin.json(demote).get("code").asText()).isEqualTo("LAST_ADMIN");
    var remove = admin.call("DELETE", "/workspace/members/" + self, null, true);
    assertThat(admin.json(remove).get("code").asText()).isEqualTo("CANNOT_REMOVE_SELF");
  }

  @Test
  void twoAdminsDemotingThemselvesAtOnceKeepOneAdmin() throws Exception {
    var first = admin();
    var second = join(first, "ADMIN").browser();
    String firstId = membershipIdOf(first, me(first).get("user").get("email").asText());
    String secondId = membershipIdOf(first, me(second).get("user").get("email").asText());
    var start = new CountDownLatch(1);
    try (var pool = Executors.newFixedThreadPool(2)) {
      Future<Integer> a = pool.submit(() -> demote(first, firstId, start));
      Future<Integer> b = pool.submit(() -> demote(second, secondId, start));
      start.countDown();
      assertThat(List.of(a.get(), b.get())).containsExactlyInAnyOrder(200, 409);
    }
    assertThat(
            jdbc.sql(
                    "SELECT COUNT(*) FROM app.workspace_membership m JOIN app.workspace_membership f"
                        + " ON f.workspace_id=m.workspace_id WHERE f.id=:id AND m.role='ADMIN'")
                .param("id", UUID.fromString(firstId))
                .query(Long.class)
                .single())
        .isEqualTo(1);
  }

  @Test
  void removedMemberLosesTheWorkspaceAndOverrides() throws Exception {
    var admin = admin();
    var user = join(admin, "USER");
    String id = membershipIdOf(admin, user.email());
    admin.call(
        "PUT",
        "/workspace/members/" + id + "/permissions",
        Map.of("overrides", Map.of("evidence.read", "DENY")),
        true);
    assertThat(admin.call("DELETE", "/workspace/members/" + id, null, true).statusCode())
        .isEqualTo(204);
    assertThat(me(user.browser()).get("workspace").isNull()).isTrue();
    assertThat(user.browser().call("GET", "/workspace", null, false).statusCode()).isEqualTo(404);
    assertThat(
            jdbc.sql("SELECT COUNT(*) FROM app.permission_override WHERE membership_id=:id")
                .param("id", UUID.fromString(id))
                .query(Long.class)
                .single())
        .isZero();
    assertThat(user.browser().call("POST", "/workspace", Map.of("name", "Mine"), true).statusCode())
        .isEqualTo(201);
  }

  private int demote(Browser browser, String id, CountDownLatch start) throws Exception {
    start.await();
    return browser
        .call("PUT", "/workspace/members/" + id + "/role", Map.of("role", "USER"), true)
        .statusCode();
  }
}
