package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;
import java.util.Map;

/** Builds real two-member workspaces through the invitation API instead of SQL. */
abstract class CollaborationTestSupport extends ApiTestSupport {
  record Invite(String id, String code) {}

  record Member(Browser browser, String email) {}

  Browser admin() throws Exception {
    var admin = new Browser();
    admin.account();
    admin.create();
    return admin;
  }

  Member signedInWithoutWorkspace() throws Exception {
    var browser = new Browser();
    String email = browser.register();
    browser.login(email);
    return new Member(browser, email);
  }

  /** The id of a built-in role of the admin's workspace, by kind ("ADMIN" or "USER"). */
  String roleId(Browser admin, String kind) throws Exception {
    for (JsonNode role :
        admin.json(admin.call("GET", "/workspace/roles", null, false)).get("roles"))
      if (role.get("kind").asText().equals(kind)) return role.get("id").asText();
    throw new AssertionError("No " + kind + " role");
  }

  Invite invite(Browser admin, String email, String role) throws Exception {
    return inviteToRole(admin, email, roleId(admin, role));
  }

  Invite inviteToRole(Browser admin, String email, String roleId) throws Exception {
    var response =
        admin.call(
            "POST", "/workspace/invitations", Map.of("email", email, "role_id", roleId), true);
    assertThat(response.statusCode()).as(response.body()).isEqualTo(201);
    JsonNode body = admin.json(response);
    return new Invite(body.get("invitation").get("id").asText(), body.get("code").asText());
  }

  /** Creates a custom role and returns its detail; fails the test unless it is created. */
  JsonNode createRole(Browser admin, String name, List<String> permissions, List<String> memberIds)
      throws Exception {
    var response =
        admin.call(
            "POST",
            "/workspace/roles",
            Map.of(
                "name", name,
                "description", "",
                "permissions", permissions,
                "member_ids", memberIds),
            true);
    assertThat(response.statusCode()).as(response.body()).isEqualTo(201);
    return admin.json(response);
  }

  int accept(Member member, Invite invite) throws Exception {
    return member
        .browser()
        .call(
            "POST", "/invitations/" + invite.id() + "/accept", Map.of("code", invite.code()), true)
        .statusCode();
  }

  Member join(Browser admin, String role) throws Exception {
    return joinRole(admin, roleId(admin, role));
  }

  Member joinRole(Browser admin, String roleId) throws Exception {
    var member = signedInWithoutWorkspace();
    assertThat(accept(member, inviteToRole(admin, member.email(), roleId))).isEqualTo(204);
    return member;
  }

  String membershipIdOf(Browser admin, String email) throws Exception {
    for (JsonNode member : admin.json(admin.call("GET", "/workspace/members", null, false)))
      if (member.get("email").asText().equals(email)) return member.get("membership_id").asText();
    throw new AssertionError("No member " + email);
  }

  JsonNode me(Browser browser) throws Exception {
    return browser.json(browser.call("GET", "/auth/me", null, false));
  }
}
