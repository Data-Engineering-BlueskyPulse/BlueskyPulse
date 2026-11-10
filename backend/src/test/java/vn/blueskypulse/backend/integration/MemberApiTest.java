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
    assertThat(members.findValuesAsText("role")).containsExactly("ADMIN", "USER");
    assertThat(members.findValuesAsText("role_name")).containsExactly("Admin", "User");
    assertThat(members.findValues("is_self").stream().filter(v -> v.asBoolean())).hasSize(1);
    assertThat(user.browser().call("GET", "/workspace/members", null, false).statusCode())
        .isEqualTo(403);
    assertThat(me(user.browser()).get("workspace").get("effective_permissions").toString())
        .doesNotContain("members.")
        .doesNotContain("permissions.");
    assertThat(new Browser().call("GET", "/workspace/members", null, false).statusCode())
        .isEqualTo(401);
  }

  @Test
  void membersOfAnotherWorkspaceAreNotFound() throws Exception {
    var admin = admin();
    var otherAdmin = admin();
    var stranger = join(otherAdmin, "USER");
    String strangerId = membershipIdOf(otherAdmin, stranger.email());
    Map<String, String> ownAdminRole = Map.of("role_id", roleId(admin, "ADMIN"));
    assertThat(
            admin
                .call("PUT", "/workspace/members/" + strangerId + "/role", ownAdminRole, true)
                .statusCode())
        .isEqualTo(404);
    assertThat(admin.call("DELETE", "/workspace/members/" + strangerId, null, true).statusCode())
        .isEqualTo(404);
    assertThat(
            admin
                .call("PUT", "/workspace/members/not-a-uuid/role", ownAdminRole, true)
                .statusCode())
        .isEqualTo(404);
  }

  @Test
  void roleChangeAppliesFromTheNextRequestAndRoleIdsStayInsideTheWorkspace() throws Exception {
    var admin = admin();
    var user = join(admin, "USER");
    String id = membershipIdOf(admin, user.email());
    var reviewer = createRole(admin, "Reviewer", List.of("analytics.read"), List.of());

    var custom =
        admin.call(
            "PUT",
            "/workspace/members/" + id + "/role",
            Map.of("role_id", reviewer.get("id").asText()),
            true);
    assertThat(custom.statusCode()).isEqualTo(200);
    assertThat(admin.json(custom).get("role").asText()).isEqualTo("CUSTOM");
    assertThat(admin.json(custom).get("role_name").asText()).isEqualTo("Reviewer");
    var asReviewer = me(user.browser()).get("workspace");
    assertThat(asReviewer.get("role_name").asText()).isEqualTo("Reviewer");
    assertThat(asReviewer.get("effective_permissions")).hasSize(1);

    var promoted =
        admin.call(
            "PUT",
            "/workspace/members/" + id + "/role",
            Map.of("role_id", roleId(admin, "ADMIN")),
            true);
    assertThat(promoted.statusCode()).isEqualTo(200);
    assertThat(me(user.browser()).get("workspace").get("effective_permissions")).hasSize(16);

    var otherAdmin = admin();
    for (String bad :
        List.of("not-a-uuid", roleId(otherAdmin, "ADMIN"), UUID.randomUUID().toString())) {
      var response =
          admin.call("PUT", "/workspace/members/" + id + "/role", Map.of("role_id", bad), true);
      assertThat(response.statusCode()).as(bad).isEqualTo(400);
      assertThat(admin.json(response).get("field_errors").has("role_id")).isTrue();
    }
  }

  @Test
  void lastAdminCannotBeDemotedAndSelfRemovalIsBlocked() throws Exception {
    var admin = admin();
    var adminEmail = me(admin).get("user").get("email").asText();
    String self = membershipIdOf(admin, adminEmail);
    var demote =
        admin.call(
            "PUT",
            "/workspace/members/" + self + "/role",
            Map.of("role_id", roleId(admin, "USER")),
            true);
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
    String userRole = roleId(first, "USER");
    var start = new CountDownLatch(1);
    try (var pool = Executors.newFixedThreadPool(2)) {
      Future<Integer> a = pool.submit(() -> demote(first, firstId, userRole, start));
      Future<Integer> b = pool.submit(() -> demote(second, secondId, userRole, start));
      start.countDown();
      assertThat(List.of(a.get(), b.get())).containsExactlyInAnyOrder(200, 409);
    }
    assertThat(
            jdbc.sql(
                    "SELECT COUNT(*) FROM app.workspace_membership m"
                        + " JOIN app.workspace_role r ON r.id=m.role_id"
                        + " JOIN app.workspace_membership f ON f.workspace_id=m.workspace_id"
                        + " WHERE f.id=:id AND r.builtin_code='ADMIN'")
                .param("id", UUID.fromString(firstId))
                .query(Long.class)
                .single())
        .isEqualTo(1);
  }

  @Test
  void removedMemberLosesTheWorkspaceAndCanStartOwn() throws Exception {
    var admin = admin();
    var user = join(admin, "USER");
    String id = membershipIdOf(admin, user.email());
    // Rows from the retired per-member overrides must not block removal.
    jdbc.sql(
            "INSERT INTO app.permission_override(membership_id,permission_code,effect)"
                + " VALUES(:id,'evidence.read','DENY')")
        .param("id", UUID.fromString(id))
        .update();
    assertThat(admin.call("DELETE", "/workspace/members/" + id, null, true).statusCode())
        .isEqualTo(204);
    assertThat(me(user.browser()).get("workspace").isNull()).isTrue();
    assertThat(user.browser().call("GET", "/workspace", null, false).statusCode()).isEqualTo(404);
    assertThat(user.browser().call("POST", "/workspace", Map.of("name", "Mine"), true).statusCode())
        .isEqualTo(201);
  }

  private int demote(Browser browser, String id, String userRoleId, CountDownLatch start)
      throws Exception {
    start.await();
    return browser
        .call("PUT", "/workspace/members/" + id + "/role", Map.of("role_id", userRoleId), true)
        .statusCode();
  }
}
