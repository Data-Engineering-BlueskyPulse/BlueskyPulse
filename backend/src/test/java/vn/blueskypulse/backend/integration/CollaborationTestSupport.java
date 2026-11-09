package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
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

  Invite invite(Browser admin, String email, String role) throws Exception {
    var response =
        admin.call("POST", "/workspace/invitations", Map.of("email", email, "role", role), true);
    assertThat(response.statusCode()).as(response.body()).isEqualTo(201);
    JsonNode body = admin.json(response);
    return new Invite(body.get("invitation").get("id").asText(), body.get("code").asText());
  }

  int accept(Member member, Invite invite) throws Exception {
    return member
        .browser()
        .call(
            "POST", "/invitations/" + invite.id() + "/accept", Map.of("code", invite.code()), true)
        .statusCode();
  }

  Member join(Browser admin, String role) throws Exception {
    var member = signedInWithoutWorkspace();
    assertThat(accept(member, invite(admin, member.email(), role))).isEqualTo(204);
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
