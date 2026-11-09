package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import java.util.*;
import java.util.concurrent.*;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class WorkspaceIntegrationTest extends ApiTestSupport {
  @Autowired Flyway flyway;

  @Test
  void workspaceIsolationAndPermissionsAreReevaluated() throws Exception {
    var a = new Browser();
    a.account();
    var wa = a.create();
    String id = wa.get("id").asText();
    assertThat(wa.get("pipeline").get("status").asText()).isEqualTo("pending");
    assertThat(wa.get("effective_permissions")).hasSize(16);
    var b = new Browser();
    b.account();
    var wb = b.create();
    assertThat(wb.get("id").asText()).isNotEqualTo(id);
    assertThat(a.call("POST", "/workspace", Map.of("name", "Second"), true).statusCode())
        .isEqualTo(409);
    assertThat(
            a.call("PUT", "/workspace", Map.of("name", "Changed", "description", "Private"), true)
                .statusCode())
        .isEqualTo(200);
    assertThat(b.json(b.call("GET", "/workspace", null, false)).get("name").asText())
        .isEqualTo("My workspace");
    assertThat(
            a.call(
                    "PUT",
                    "/workspace",
                    Map.of("name", "X", "description", "", "id", wb.get("id").asText()),
                    true)
                .statusCode())
        .isEqualTo(400);
    jdbc.sql("UPDATE app.workspace_membership SET role='USER' WHERE workspace_id=:id")
        .param("id", UUID.fromString(id))
        .update();
    UUID membership =
        jdbc.sql("SELECT id FROM app.workspace_membership WHERE workspace_id=:id")
            .param("id", UUID.fromString(id))
            .query(UUID.class)
            .single();
    assertThat(
            a.call("PUT", "/workspace", Map.of("name", "Denied", "description", ""), true)
                .statusCode())
        .isEqualTo(403);
    jdbc.sql(
            "INSERT INTO app.permission_override(membership_id,permission_code,effect) VALUES(:id,'workspace.update','ALLOW')")
        .param("id", membership)
        .update();
    assertThat(
            a.call("PUT", "/workspace", Map.of("name", "Allowed", "description", ""), true)
                .statusCode())
        .isEqualTo(200);
    jdbc.sql(
            "INSERT INTO app.permission_override(membership_id,permission_code,effect) VALUES(:id,'workspace.read','DENY')")
        .param("id", membership)
        .update();
    assertThat(a.call("GET", "/workspace", null, false).statusCode()).isEqualTo(403);
    assertThat(
            a.call("PUT", "/workspace", Map.of("name", "Denied", "description", ""), true)
                .statusCode())
        .isEqualTo(403);
    var me = a.json(a.call("GET", "/auth/me", null, false));
    assertThat(me.get("workspace").has("name")).isFalse();
    assertThat(me.get("workspace").has("pipeline")).isFalse();
  }

  @Test
  void concurrentWorkspaceCreationRollsBackOrphans() throws Exception {
    var a = new Browser();
    String email = a.register();
    a.login(email);
    var b = new Browser();
    b.login(email);
    try (var executor = Executors.newFixedThreadPool(2)) {
      var start = new CountDownLatch(1);
      var body = Map.of("name", "Race");
      var one =
          executor.submit(
              () -> {
                start.await();
                return a.call("POST", "/workspace", body, true).statusCode();
              });
      var two =
          executor.submit(
              () -> {
                start.await();
                return b.call("POST", "/workspace", body, true).statusCode();
              });
      start.countDown();
      assertThat(List.of(one.get(), two.get())).containsExactlyInAnyOrder(201, 409);
    }
    assertThat(
            jdbc.sql(
                    "SELECT count(*) FROM app.workspace WHERE created_by=(SELECT id FROM app.user_account WHERE email=:email)")
                .param("email", email)
                .query(Integer.class)
                .single())
        .isEqualTo(1);
    assertThat(
            jdbc.sql(
                    "SELECT count(*) FROM app.pipeline_binding p JOIN app.workspace w ON w.id=p.workspace_id JOIN app.user_account u ON u.id=w.created_by WHERE u.email=:email")
                .param("email", email)
                .query(Integer.class)
                .single())
        .isEqualTo(1);
  }

  @Test
  void migrationIsRepeatableAndLeavesPublicSentinel() {
    jdbc.sql(
            "CREATE TABLE IF NOT EXISTS public.app_test_sentinel(id int PRIMARY KEY, sentinel_value text)")
        .update();
    jdbc.sql("INSERT INTO public.app_test_sentinel VALUES(1,'preserve') ON CONFLICT DO NOTHING")
        .update();
    flyway.migrate();
    flyway.migrate();
    assertThat(
            jdbc.sql("SELECT sentinel_value FROM public.app_test_sentinel WHERE id=1")
                .query(String.class)
                .single())
        .isEqualTo("preserve");
    assertThat(
            jdbc.sql(
                    "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('user_account','workspace','spring_session','flyway_schema_history')")
                .query(Integer.class)
                .single())
        .isZero();
  }
}
