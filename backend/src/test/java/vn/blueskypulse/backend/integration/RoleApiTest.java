package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.net.http.HttpResponse;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class RoleApiTest extends CollaborationTestSupport {
  @Test
  void listsBuiltInRolesWithCountsAndTheActionCatalogue() throws Exception {
    var admin = admin();
    join(admin, "USER");
    var list = admin.json(admin.call("GET", "/workspace/roles", null, false));
    var roles = list.get("roles");
    assertThat(roles).hasSize(2);
    assertThat(roles.get(0).get("kind").asText()).isEqualTo("ADMIN");
    assertThat(roles.get(0).get("name").asText()).isEqualTo("Admin");
    assertThat(roles.get(0).get("enabled_count").asInt()).isEqualTo(16);
    assertThat(roles.get(0).get("member_count").asInt()).isEqualTo(1);
    assertThat(roles.get(1).get("kind").asText()).isEqualTo("USER");
    assertThat(roles.get(1).get("enabled_count").asInt()).isEqualTo(6);
    assertThat(roles.get(1).get("member_count").asInt()).isEqualTo(1);
    var actions = list.get("actions");
    assertThat(actions).hasSize(16);
    assertThat(action(actions, "members.invite").get("assignable").asBoolean()).isFalse();
    assertThat(action(actions, "evidence.read").get("assignable").asBoolean()).isTrue();
    assertThat(action(actions, "topics.manage").get("available").asBoolean()).isFalse();
    assertThat(action(actions, "topics.manage").get("requires").asText()).isEqualTo("topics.read");
  }

  @Test
  void detailsDescribeWhatEachBuiltInRoleMayChange() throws Exception {
    var admin = admin();
    var adminRole = detail(admin, roleId(admin, "ADMIN"));
    assertThat(adminRole.get("permissions")).hasSize(16);
    assertThat(adminRole.get("default_permissions").isNull()).isTrue();
    assertThat(adminRole.get("can_edit_details").asBoolean()).isFalse();
    assertThat(adminRole.get("can_edit_permissions").asBoolean()).isFalse();
    assertThat(adminRole.get("can_delete").asBoolean()).isFalse();
    assertThat(adminRole.get("assigned_users")).hasSize(1);
    var userRole = detail(admin, roleId(admin, "USER"));
    assertThat(userRole.get("default_permissions")).hasSize(6);
    assertThat(userRole.get("can_edit_permissions").asBoolean()).isTrue();
    assertThat(userRole.get("can_edit_details").asBoolean()).isFalse();
    assertThat(userRole.get("can_delete").asBoolean()).isFalse();
  }

  @Test
  void onlyAdminsReadOrChangeRolesAndAnonymousIsRejected() throws Exception {
    var admin = admin();
    var user = join(admin, "USER");
    String userRole = roleId(admin, "USER");
    assertThat(user.browser().call("GET", "/workspace/roles", null, false).statusCode())
        .isEqualTo(403);
    assertThat(user.browser().call("GET", "/workspace/roles/" + userRole, null, false).statusCode())
        .isEqualTo(403);
    assertThat(
            write(user.browser(), "POST", "/workspace/roles", body("X", List.of(), List.of()))
                .statusCode())
        .isEqualTo(403);
    assertThat(new Browser().call("GET", "/workspace/roles", null, false).statusCode())
        .isEqualTo(401);
  }

  @Test
  void createsACustomRoleAndItsPermissionsApplyToAssignedMembersImmediately() throws Exception {
    var admin = admin();
    var member = join(admin, "USER");
    String membershipId = membershipIdOf(admin, member.email());
    var role =
        createRole(
            admin, "Reviewer", List.of("analytics.read", "evidence.read"), List.of(membershipId));
    assertThat(role.get("kind").asText()).isEqualTo("CUSTOM");
    assertThat(role.get("can_delete").asBoolean()).isTrue();
    assertThat(role.get("assigned_users")).hasSize(1);
    assertThat(role.get("assigned_users").get(0).get("email").asText()).isEqualTo(member.email());
    var workspace = me(member.browser()).get("workspace");
    assertThat(workspace.get("role_name").asText()).isEqualTo("Reviewer");
    assertThat(workspace.get("effective_permissions").toString())
        .contains("analytics.read", "evidence.read")
        .doesNotContain("workspace.read");

    var update =
        write(
            admin,
            "PUT",
            "/workspace/roles/" + role.get("id").asText(),
            body("Reviewer", List.of("analytics.read"), List.of(membershipId)));
    assertThat(update.statusCode()).isEqualTo(200);
    assertThat(me(member.browser()).get("workspace").get("effective_permissions")).hasSize(1);
  }

  @Test
  void validatesNamesPermissionsAndTheRoleLimit() throws Exception {
    var admin = admin();
    createRole(admin, "Reviewer", List.of("analytics.read"), List.of());
    assertField(
        write(admin, "POST", "/workspace/roles", body("reviewer", List.of(), List.of())),
        409,
        "ROLE_NAME_EXISTS",
        "name");
    assertField(
        write(admin, "POST", "/workspace/roles", body("Admin", List.of(), List.of())),
        409,
        "ROLE_NAME_EXISTS",
        "name");
    assertField(
        write(admin, "POST", "/workspace/roles", body("  ", List.of(), List.of())),
        400,
        "VALIDATION_ERROR",
        "name");
    assertField(
        write(admin, "POST", "/workspace/roles", body("x".repeat(41), List.of(), List.of())),
        400,
        "VALIDATION_ERROR",
        "name");
    assertField(
        write(admin, "POST", "/workspace/roles", body("A", List.of("members.invite"), List.of())),
        400,
        "VALIDATION_ERROR",
        "members.invite");
    assertField(
        write(
            admin, "POST", "/workspace/roles", body("B", List.of("permissions.manage"), List.of())),
        400,
        "VALIDATION_ERROR",
        "permissions.manage");
    assertField(
        write(admin, "POST", "/workspace/roles", body("C", List.of("drop.tables"), List.of())),
        400,
        "VALIDATION_ERROR",
        "drop.tables");
    assertField(
        write(admin, "POST", "/workspace/roles", body("D", List.of("topics.manage"), List.of())),
        400,
        "VALIDATION_ERROR",
        "topics.manage");
    var ok =
        write(
            admin,
            "POST",
            "/workspace/roles",
            body("E", List.of("topics.read", "topics.manage"), List.of()));
    assertThat(ok.statusCode()).isEqualTo(201);

    for (int i = 0; i < 18; i++) createRole(admin, "Role " + i, List.of(), List.of());
    var limit =
        write(admin, "POST", "/workspace/roles", body("One too many", List.of(), List.of()));
    assertThat(limit.statusCode()).isEqualTo(409);
    assertThat(admin.json(limit).get("code").asText()).isEqualTo("ROLE_LIMIT");
  }

  @Test
  void builtInRolesKeepTheirIdentityButUserPermissionsCanBeEditedAndRestored() throws Exception {
    var admin = admin();
    var member = join(admin, "USER");
    String adminRole = roleId(admin, "ADMIN");
    String userRole = roleId(admin, "USER");

    assertThat(
            admin
                .json(
                    write(admin, "PUT", "/workspace/roles/" + adminRole, body("Boss", null, null)))
                .get("code")
                .asText())
        .isEqualTo("BUILT_IN_ROLE");
    assertThat(
            admin
                .json(
                    write(
                        admin,
                        "PUT",
                        "/workspace/roles/" + adminRole,
                        body(null, List.of("analytics.read"), null)))
                .get("code")
                .asText())
        .isEqualTo("BUILT_IN_ROLE");
    assertThat(
            write(admin, "PUT", "/workspace/roles/" + userRole, body("Reader", null, null))
                .statusCode())
        .isEqualTo(409);
    assertThat(admin.call("DELETE", "/workspace/roles/" + adminRole, null, true).statusCode())
        .isEqualTo(409);
    assertThat(admin.call("DELETE", "/workspace/roles/" + userRole, null, true).statusCode())
        .isEqualTo(409);

    var edited =
        write(
            admin,
            "PUT",
            "/workspace/roles/" + userRole,
            body(null, List.of("analytics.read"), null));
    assertThat(edited.statusCode()).isEqualTo(200);
    assertThat(me(member.browser()).get("workspace").get("effective_permissions")).hasSize(1);

    var defaults = detail(admin, userRole).get("default_permissions");
    List<String> restore = new ArrayList<>();
    defaults.forEach(code -> restore.add(code.asText()));
    assertThat(
            write(admin, "PUT", "/workspace/roles/" + userRole, body(null, restore, null))
                .statusCode())
        .isEqualTo(200);
    assertThat(me(member.browser()).get("workspace").get("effective_permissions")).hasSize(6);
  }

  @Test
  void assignedUsersMovePeopleBetweenRolesAndUserCannotLoseAnyone() throws Exception {
    var admin = admin();
    var a = join(admin, "USER");
    var b = join(admin, "USER");
    String aId = membershipIdOf(admin, a.email());
    String bId = membershipIdOf(admin, b.email());
    var role = createRole(admin, "Reviewer", List.of("analytics.read"), List.of(aId));
    String roleId = role.get("id").asText();

    // Adding b moves b out of User; leaving a out sends a back to User.
    var swap = write(admin, "PUT", "/workspace/roles/" + roleId, body(null, null, List.of(bId)));
    assertThat(swap.statusCode()).isEqualTo(200);
    assertThat(me(a.browser()).get("workspace").get("role").asText()).isEqualTo("USER");
    assertThat(me(b.browser()).get("workspace").get("role_name").asText()).isEqualTo("Reviewer");

    // The User role cannot drop someone; they must be assigned to another role instead.
    var cannotRemove =
        write(
            admin, "PUT", "/workspace/roles/" + roleId(admin, "USER"), body(null, null, List.of()));
    assertThat(cannotRemove.statusCode()).isEqualTo(400);
    assertThat(admin.json(cannotRemove).get("field_errors").has("member_ids")).isTrue();

    // Unknown, foreign and malformed member ids are field errors.
    var foreign = join(admin(), "USER");
    for (String bad : List.of("not-a-uuid", UUID.randomUUID().toString(), foreignId(foreign)))
      assertThat(
              write(admin, "PUT", "/workspace/roles/" + roleId, body(null, null, List.of(bad)))
                  .statusCode())
          .as(bad)
          .isEqualTo(400);
  }

  @Test
  void theLastAdminCannotLeaveTheAdminRoleButAnotherAdminCanTakeOver() throws Exception {
    var admin = admin();
    var other = join(admin, "USER");
    String adminRole = roleId(admin, "ADMIN");
    String adminId = membershipIdOf(admin, me(admin).get("user").get("email").asText());
    String otherId = membershipIdOf(admin, other.email());

    var emptied = write(admin, "PUT", "/workspace/roles/" + adminRole, body(null, null, List.of()));
    assertThat(emptied.statusCode()).isEqualTo(409);
    assertThat(admin.json(emptied).get("code").asText()).isEqualTo("LAST_ADMIN");
    assertThat(me(admin).get("workspace").get("role").asText()).isEqualTo("ADMIN");

    var both =
        write(
            admin,
            "PUT",
            "/workspace/roles/" + adminRole,
            body(null, null, List.of(adminId, otherId)));
    assertThat(both.statusCode()).isEqualTo(200);
    assertThat(me(other.browser()).get("workspace").get("effective_permissions")).hasSize(16);

    var handOver =
        write(admin, "PUT", "/workspace/roles/" + adminRole, body(null, null, List.of(otherId)));
    assertThat(handOver.statusCode()).isEqualTo(200);
    assertThat(me(admin).get("workspace").get("role").asText()).isEqualTo("USER");
  }

  @Test
  void deletingACustomRoleMovesMembersAndOpenInvitationsToUser() throws Exception {
    var admin = admin();
    var member = join(admin, "USER");
    var role =
        createRole(
            admin,
            "Reviewer",
            List.of("analytics.read"),
            List.of(membershipIdOf(admin, member.email())));
    String roleId = role.get("id").asText();
    var invitee = signedInWithoutWorkspace();
    var invite = inviteToRole(admin, invitee.email(), roleId);

    assertThat(admin.call("DELETE", "/workspace/roles/" + roleId, null, true).statusCode())
        .isEqualTo(204);
    assertThat(admin.call("GET", "/workspace/roles/" + roleId, null, false).statusCode())
        .isEqualTo(404);
    assertThat(me(member.browser()).get("workspace").get("role").asText()).isEqualTo("USER");
    assertThat(
            admin
                .json(admin.call("GET", "/workspace/invitations", null, false))
                .get(0)
                .get("role")
                .asText())
        .isEqualTo("USER");
    assertThat(accept(invitee, invite)).isEqualTo(204);
    assertThat(me(invitee.browser()).get("workspace").get("role").asText()).isEqualTo("USER");
  }

  @Test
  void rolesOfAnotherWorkspaceAreNotFound() throws Exception {
    var admin = admin();
    var other = admin();
    var foreignRole = createRole(other, "Secret", List.of("analytics.read"), List.of());
    String id = foreignRole.get("id").asText();
    assertThat(admin.call("GET", "/workspace/roles/" + id, null, false).statusCode())
        .isEqualTo(404);
    assertThat(write(admin, "PUT", "/workspace/roles/" + id, body("Mine", null, null)).statusCode())
        .isEqualTo(404);
    assertThat(admin.call("DELETE", "/workspace/roles/" + id, null, true).statusCode())
        .isEqualTo(404);
    assertThat(admin.call("GET", "/workspace/roles/not-a-uuid", null, false).statusCode())
        .isEqualTo(404);
    assertThat(admin.json(admin.call("GET", "/workspace/roles", null, false)).toString())
        .doesNotContain("Secret");
  }

  private String foreignId(Member foreign) throws Exception {
    return me(foreign.browser()).get("user").get("id").asText();
  }

  private JsonNode detail(Browser browser, String id) throws Exception {
    var response = browser.call("GET", "/workspace/roles/" + id, null, false);
    assertThat(response.statusCode()).isEqualTo(200);
    return browser.json(response);
  }

  private static JsonNode action(JsonNode actions, String code) {
    for (JsonNode action : actions) if (action.get("code").asText().equals(code)) return action;
    throw new AssertionError(code);
  }

  private static Map<String, Object> body(
      String name, List<String> permissions, List<String> memberIds) {
    var body = new HashMap<String, Object>();
    if (name != null) body.put("name", name);
    if (permissions != null) body.put("permissions", permissions);
    if (memberIds != null) body.put("member_ids", memberIds);
    return body;
  }

  private HttpResponse<String> write(
      Browser browser, String method, String path, Map<String, Object> body) throws Exception {
    return browser.call(method, path, body, true);
  }

  private void assertField(HttpResponse<String> response, int status, String code, String field)
      throws Exception {
    assertThat(response.statusCode()).as(response.body()).isEqualTo(status);
    var json = mapper.readTree(response.body());
    assertThat(json.get("code").asText()).isEqualTo(code);
    assertThat(json.get("field_errors").has(field)).as(response.body()).isTrue();
  }
}
