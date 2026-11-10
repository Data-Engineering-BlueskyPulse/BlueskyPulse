package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.*;
import java.net.*;
import java.net.http.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;

abstract class ApiTestSupport {
  @LocalServerPort int port;
  @Autowired ObjectMapper mapper;
  @Autowired JdbcClient jdbc;
  final String password = "Strong password 🦋 123";

  static final List<String> USER_DEFAULT_PERMISSIONS =
      List.of(
          "analytics.read",
          "evidence.read",
          "workspace.read",
          "topics.read",
          "hashtags.read",
          "watchlists.read");

  private record RoleOfMember(UUID roleId, UUID workspaceId, String builtinCode) {}

  UUID membershipOfWorkspace(UUID workspace) {
    return jdbc.sql("SELECT id FROM app.workspace_membership WHERE workspace_id=:id")
        .param("id", workspace)
        .query(UUID.class)
        .single();
  }

  UUID membershipOfUser(UUID user) {
    return jdbc.sql("SELECT id FROM app.workspace_membership WHERE user_id=:id")
        .param("id", user)
        .query(UUID.class)
        .single();
  }

  /** Moves the member to the built-in User role of their workspace. */
  void makeUser(UUID membership) {
    jdbc.sql(
            "UPDATE app.workspace_membership m SET role_id=(SELECT r.id FROM app.workspace_role r"
                + " WHERE r.workspace_id=m.workspace_id AND r.builtin_code='USER') WHERE m.id=:id")
        .param("id", membership)
        .update();
  }

  void deny(UUID membership, String permission) {
    changePermission(membership, permission, false);
  }

  void allow(UUID membership, String permission) {
    changePermission(membership, permission, true);
  }

  /**
   * Gives the member a private custom role that starts from the User defaults, then switches one
   * permission on or off. Repeated calls keep changing that same role.
   */
  private void changePermission(UUID membership, String permission, boolean allowed) {
    var current =
        jdbc.sql(
                "SELECT r.id, r.workspace_id, r.builtin_code FROM app.workspace_membership m"
                    + " JOIN app.workspace_role r ON r.id=m.role_id WHERE m.id=:id")
            .param("id", membership)
            .query(
                (rs, n) ->
                    new RoleOfMember(
                        rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3)))
            .single();
    UUID role = current.roleId();
    if (current.builtinCode() != null) {
      role = UUID.randomUUID();
      jdbc.sql("INSERT INTO app.workspace_role(id,workspace_id,name) VALUES(:id,:workspace,:name)")
          .param("id", role)
          .param("workspace", current.workspaceId())
          .param("name", "Test " + role.toString().substring(0, 8))
          .update();
      for (String code : USER_DEFAULT_PERMISSIONS) insertRolePermission(role, code);
      jdbc.sql("UPDATE app.workspace_membership SET role_id=:role WHERE id=:id")
          .param("role", role)
          .param("id", membership)
          .update();
    }
    jdbc.sql(
            "DELETE FROM app.workspace_role_permission WHERE role_id=:role AND permission_code=:code")
        .param("role", role)
        .param("code", permission)
        .update();
    if (allowed) insertRolePermission(role, permission);
  }

  private void insertRolePermission(UUID role, String code) {
    jdbc.sql("INSERT INTO app.workspace_role_permission(role_id,permission_code) VALUES(:r,:c)")
        .param("r", role)
        .param("c", code)
        .update();
  }

  class Browser {
    final CookieManager cookies = new CookieManager(null, CookiePolicy.ACCEPT_ALL);
    final HttpClient client = HttpClient.newBuilder().cookieHandler(cookies).build();
    String token;

    HttpResponse<String> call(String method, String path, Object body, boolean csrf)
        throws Exception {
      var builder =
          HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1" + path))
              .header("Content-Type", "application/json");
      if (csrf) builder.header("X-CSRF-TOKEN", token);
      return client.send(
          builder
              .method(
                  method,
                  body == null
                      ? HttpRequest.BodyPublishers.noBody()
                      : HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body)))
              .build(),
          HttpResponse.BodyHandlers.ofString());
    }

    JsonNode json(HttpResponse<String> response) throws Exception {
      return mapper.readTree(response.body());
    }

    void csrf() throws Exception {
      var response = call("GET", "/auth/csrf", null, false);
      assertThat(response.statusCode()).isEqualTo(200);
      token = json(response).get("token").asText();
    }

    String email() {
      return UUID.randomUUID() + "@example.com";
    }

    String register() throws Exception {
      String email = email();
      csrf();
      assertThat(
              call(
                      "POST",
                      "/auth/register",
                      Map.of("email", email, "password", password, "display_name", "Demo User"),
                      true)
                  .statusCode())
          .isEqualTo(201);
      return email;
    }

    void login(String email) throws Exception {
      csrf();
      assertThat(
              call("POST", "/auth/login", Map.of("email", email, "password", password), true)
                  .statusCode())
          .isEqualTo(200);
      csrf();
    }

    void account() throws Exception {
      login(register());
    }

    JsonNode create() throws Exception {
      var response = call("POST", "/workspace", Map.of("name", "My workspace"), true);
      assertThat(response.statusCode()).isEqualTo(201);
      return json(response);
    }
  }
}
