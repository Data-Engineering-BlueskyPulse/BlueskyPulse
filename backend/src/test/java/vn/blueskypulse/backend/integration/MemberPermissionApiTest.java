package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class MemberPermissionApiTest extends CollaborationTestSupport {
  @Test
  void matrixShowsDefaultsOverridesAndAvailability() throws Exception {
    var admin = admin();
    var user = join(admin, "USER");
    String id = membershipIdOf(admin, user.email());
    var view =
        admin.json(admin.call("GET", "/workspace/members/" + id + "/permissions", null, false));
    assertThat(view.get("actions")).hasSize(16);
    var evidence = action(view, "evidence.read");
    assertThat(evidence.get("role_default").asBoolean()).isTrue();
    assertThat(evidence.get("override").asText()).isEqualTo("INHERIT");
    assertThat(evidence.get("overridable").asBoolean()).isTrue();
    assertThat(action(view, "members.invite").get("overridable").asBoolean()).isFalse();
    assertThat(action(view, "topics.manage").get("available").asBoolean()).isFalse();
    assertThat(action(view, "topics.manage").get("requires").asText()).isEqualTo("topics.read");
    var roles = admin.json(admin.call("GET", "/workspace/roles", null, false));
    assertThat(roles.get("actions")).hasSize(16);
    assertThat(user.browser().call("GET", "/workspace/roles", null, false).statusCode())
        .isEqualTo(200);
  }

  @Test
  void overridesApplyFromTheNextRequestAndCanBeReset() throws Exception {
    var admin = admin();
    var user = join(admin, "USER");
    String id = membershipIdOf(admin, user.email());
    var saved = save(admin, id, Map.of("workspace.update", "ALLOW", "evidence.read", "DENY"));
    assertThat(saved.statusCode()).isEqualTo(200);
    var permissions = me(user.browser()).get("workspace").get("effective_permissions").toString();
    assertThat(permissions).contains("workspace.update").doesNotContain("evidence.read");
    assertThat(save(admin, id, Map.of()).statusCode()).isEqualTo(200);
    assertThat(me(user.browser()).get("workspace").get("effective_permissions").toString())
        .contains("evidence.read")
        .doesNotContain("workspace.update");
  }

  @Test
  void rejectsAdminTargetsAdminOnlyActionsAndManageWithoutRead() throws Exception {
    var admin = admin();
    var user = join(admin, "USER");
    var other = join(admin, "ADMIN");
    String userId = membershipIdOf(admin, user.email());
    var adminTarget = save(admin, membershipIdOf(admin, other.email()), Map.of());
    assertThat(admin.json(adminTarget).get("code").asText()).isEqualTo("TARGET_IS_ADMIN");
    var adminOnly = save(admin, userId, Map.of("members.invite", "ALLOW"));
    assertThat(adminOnly.statusCode()).isEqualTo(400);
    assertThat(admin.json(adminOnly).get("field_errors").has("members.invite")).isTrue();
    var conflict = save(admin, userId, Map.of("topics.manage", "ALLOW", "topics.read", "DENY"));
    assertThat(conflict.statusCode()).isEqualTo(400);
    assertThat(admin.json(conflict).get("field_errors").has("topics.manage")).isTrue();
    var unknown = save(admin, userId, Map.of("drop.tables", "ALLOW"));
    assertThat(admin.json(unknown).get("field_errors").has("drop.tables")).isTrue();
    assertThat(
            user.browser()
                .call(
                    "PUT",
                    "/workspace/members/" + userId + "/permissions",
                    Map.of("overrides", Map.of("workspace.update", "ALLOW")),
                    true)
                .statusCode())
        .isEqualTo(403);
  }

  private java.net.http.HttpResponse<String> save(
      Browser admin, String id, Map<String, String> overrides) throws Exception {
    return admin.call(
        "PUT", "/workspace/members/" + id + "/permissions", Map.of("overrides", overrides), true);
  }

  private static JsonNode action(JsonNode view, String code) {
    for (JsonNode action : view.get("actions"))
      if (action.get("code").asText().equals(code)) return action;
    throw new AssertionError(code);
  }
}
