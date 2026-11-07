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
