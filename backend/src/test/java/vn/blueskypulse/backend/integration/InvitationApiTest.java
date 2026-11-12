package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class InvitationApiTest extends CollaborationTestSupport {
  @Test
  void inviteeSeesAcceptsAndJoinsWithTheInvitedRole() throws Exception {
    var admin = admin();
    var invitee = signedInWithoutWorkspace();
    var invite = invite(admin, invitee.email().toUpperCase(Locale.ROOT), "USER");
    assertThat(invite.code()).matches("[0-9A-Z]{6}(-[0-9A-Z]{6}){3}");
    var listed = admin.json(admin.call("GET", "/workspace/invitations", null, false));
    assertThat(listed).hasSize(1);
    assertThat(listed.toString()).doesNotContain(invite.code()).doesNotContain("code_hash");
    var mine =
        invitee.browser().json(invitee.browser().call("GET", "/invitations/mine", null, false));
    assertThat(mine).hasSize(1);
    assertThat(mine.get(0).get("workspace_name").asText()).isEqualTo("My workspace");
    assertThat(mine.toString()).doesNotContain(invite.code());
    var lowerCaseCode = new Invite(invite.id(), invite.code().toLowerCase(Locale.ROOT));
    assertThat(accept(invitee, lowerCaseCode)).isEqualTo(204);
    var workspace = me(invitee.browser()).get("workspace");
    assertThat(workspace.get("role").asText()).isEqualTo("USER");
    assertThat(admin.json(admin.call("GET", "/workspace/members", null, false))).hasSize(2);
    assertThat(admin.json(admin.call("GET", "/workspace/invitations", null, false))).isEmpty();
    assertThat(accept(invitee, invite)).isEqualTo(404);
  }

  @Test
  void onlyTheInvitedEmailCanUseTheInvitation() throws Exception {
    var admin = admin();
    var invitee = signedInWithoutWorkspace();
    var other = signedInWithoutWorkspace();
    var invite = invite(admin, invitee.email(), "USER");
    assertThat(accept(other, invite)).isEqualTo(404);
    assertThat(other.browser().json(other.browser().call("GET", "/invitations/mine", null, false)))
        .isEmpty();
    assertThat(
            other
                .browser()
                .call("POST", "/invitations/" + invite.id() + "/reject", null, true)
                .statusCode())
        .isEqualTo(404);
  }

  @Test
  void wrongCodesAreCountedAndTheFifthRevokes() throws Exception {
    var admin = admin();
    var invitee = signedInWithoutWorkspace();
    var invite = invite(admin, invitee.email(), "USER");
    var wrong = new Invite(invite.id(), "AAAAAA-AAAAAA-AAAAAA-AAAAAA");
    for (int attempt = 1; attempt <= 4; attempt++) {
      var response =
          invitee
              .browser()
              .call(
                  "POST",
                  "/invitations/" + invite.id() + "/accept",
                  Map.of("code", wrong.code()),
                  true);
      assertThat(response.statusCode()).isEqualTo(400);
      assertThat(invitee.browser().json(response).get("field_errors").has("code")).isTrue();
    }
    assertThat(accept(invitee, wrong)).isEqualTo(400);
    assertThat(accept(invitee, invite)).isEqualTo(404);
    assertThat(me(invitee.browser()).get("workspace").isNull()).isTrue();
  }

  @Test
  void duplicateMemberLimitAndExpiryRules() throws Exception {
    var admin = admin();
    var member = join(admin, "USER");
    var already =
        admin.call(
            "POST",
            "/workspace/invitations",
            Map.of("email", member.email(), "role_id", roleId(admin, "USER")),
            true);
    assertThat(admin.json(already).get("code").asText()).isEqualTo("ALREADY_MEMBER");
    String email = UUID.randomUUID() + "@example.com";
    invite(admin, email, "USER");
    var duplicate =
        admin.call(
            "POST",
            "/workspace/invitations",
            Map.of("email", email, "role_id", roleId(admin, "ADMIN")),
            true);
    assertThat(admin.json(duplicate).get("code").asText()).isEqualTo("INVITATION_EXISTS");
    for (int i = 0; i < 9; i++) invite(admin, UUID.randomUUID() + "@example.com", "USER");
    var limit =
        admin.call(
            "POST",
            "/workspace/invitations",
            Map.of("email", UUID.randomUUID() + "@example.com", "role_id", roleId(admin, "USER")),
            true);
    assertThat(admin.json(limit).get("code").asText()).isEqualTo("INVITATION_LIMIT");
    jdbc.sql(
            "UPDATE app.workspace_invitation SET expires_at=CURRENT_TIMESTAMP - INTERVAL '1' DAY WHERE email=:email")
        .param("email", email)
        .update();
    assertThat(admin.json(admin.call("GET", "/workspace/invitations", null, false))).hasSize(9);
    invite(admin, email, "USER");
    var invalid =
        admin.call(
            "POST",
            "/workspace/invitations",
            Map.of("email", "nope", "role_id", roleId(admin, "USER")),
            true);
    assertThat(admin.json(invalid).get("field_errors").has("email")).isTrue();
  }

  @Test
  void revokedAndRejectedInvitationsCannotBeAccepted() throws Exception {
    var admin = admin();
    var invitee = signedInWithoutWorkspace();
    var revoked = invite(admin, invitee.email(), "USER");
    assertThat(
            admin.call("DELETE", "/workspace/invitations/" + revoked.id(), null, true).statusCode())
        .isEqualTo(204);
    assertThat(accept(invitee, revoked)).isEqualTo(404);
    var rejected = invite(admin, invitee.email(), "USER");
    assertThat(
            invitee
                .browser()
                .call("POST", "/invitations/" + rejected.id() + "/reject", null, true)
                .statusCode())
        .isEqualTo(204);
    assertThat(accept(invitee, rejected)).isEqualTo(404);
    assertThat(
            invitee.browser().call("POST", "/workspace", Map.of("name", "Own"), true).statusCode())
        .isEqualTo(201);
    var otherAdmin = admin();
    assertThat(
            otherAdmin
                .call("DELETE", "/workspace/invitations/" + rejected.id(), null, true)
                .statusCode())
        .isEqualTo(404);
  }

  @Test
  void acceptingWhileInAWorkspaceIsRejectedEvenInARace() throws Exception {
    var admin = admin();
    var busy = signedInWithoutWorkspace();
    busy.browser().create();
    assertThat(accept(busy, invite(admin, busy.email(), "USER"))).isEqualTo(409);
    var racer = signedInWithoutWorkspace();
    var invite = invite(admin, racer.email(), "USER");
    var start = new CountDownLatch(1);
    try (var pool = Executors.newFixedThreadPool(2)) {
      Future<Integer> accepted =
          pool.submit(
              () -> {
                start.await();
                return accept(racer, invite);
              });
      Future<Integer> created =
          pool.submit(
              () -> {
                start.await();
                return racer
                    .browser()
                    .call("POST", "/workspace", Map.of("name", "Race"), true)
                    .statusCode();
              });
      start.countDown();
      var results = List.of(accepted.get(), created.get());
      assertThat(results).containsAnyOf(204, 201).contains(409);
    }
    assertThat(
            jdbc.sql(
                    "SELECT COUNT(*) FROM app.workspace_membership m JOIN app.user_account u"
                        + " ON u.id=m.user_id WHERE u.email=:email")
                .param("email", racer.email())
                .query(Long.class)
                .single())
        .isEqualTo(1);
  }

  @Test
  void invitingToACustomRoleGivesThatRoleAndRoleIdsStayInsideTheWorkspace() throws Exception {
    var admin = admin();
    var role = createRole(admin, "Reviewer", List.of("analytics.read"), List.of());
    var invitee = signedInWithoutWorkspace();
    var invite = inviteToRole(admin, invitee.email(), role.get("id").asText());
    var listed = admin.json(admin.call("GET", "/workspace/invitations", null, false));
    assertThat(listed.get(0).get("role").asText()).isEqualTo("CUSTOM");
    assertThat(listed.get(0).get("role_name").asText()).isEqualTo("Reviewer");
    assertThat(accept(invitee, invite)).isEqualTo(204);
    var workspace = me(invitee.browser()).get("workspace");
    assertThat(workspace.get("role").asText()).isEqualTo("CUSTOM");
    assertThat(workspace.get("role_name").asText()).isEqualTo("Reviewer");
    assertThat(workspace.get("effective_permissions")).hasSize(1);

    var other = admin();
    var foreign =
        admin.call(
            "POST",
            "/workspace/invitations",
            Map.of("email", UUID.randomUUID() + "@example.com", "role_id", roleId(other, "USER")),
            true);
    assertThat(foreign.statusCode()).isEqualTo(400);
    assertThat(admin.json(foreign).get("field_errors").has("role_id")).isTrue();
    var malformed =
        admin.call(
            "POST",
            "/workspace/invitations",
            Map.of("email", UUID.randomUUID() + "@example.com", "role_id", "nope"),
            true);
    assertThat(malformed.statusCode()).isEqualTo(400);
  }

  @Test
  void usersWithoutInvitePermissionCannotInvite() throws Exception {
    var admin = admin();
    var user = join(admin, "USER");
    assertThat(
            user.browser()
                .call(
                    "POST",
                    "/workspace/invitations",
                    Map.of("email", "x@example.com", "role_id", roleId(admin, "USER")),
                    true)
                .statusCode())
        .isEqualTo(403);
    assertThat(user.browser().call("GET", "/workspace/invitations", null, false).statusCode())
        .isEqualTo(403);
  }
}
