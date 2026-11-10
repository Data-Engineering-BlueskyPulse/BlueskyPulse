package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class AuthFlowTest extends ApiTestSupport {
  @Test
  void registrationCanonicalHashValidationAndNoAutoLogin() throws Exception {
    var b = new Browser();
    b.csrf();
    String email = b.email();
    var response =
        b.call(
            "POST",
            "/auth/register",
            Map.of(
                "email",
                " " + email.toUpperCase(Locale.ROOT) + " ",
                "password",
                password,
                "display_name",
                " Demo User "),
            true);
    assertThat(response.statusCode()).isEqualTo(201);
    assertThat(response.body()).doesNotContain("password", "hash");
    assertThat(b.json(response).get("email").asText()).isEqualTo(email);
    assertThat(b.call("GET", "/auth/me", null, false).statusCode()).isEqualTo(401);
    String hash =
        jdbc.sql("SELECT password_hash FROM app.user_account WHERE email=:e")
            .param("e", email)
            .query(String.class)
            .single();
    assertThat(hash).startsWith("{pbkdf2@SpringSecurity_v5_8}").doesNotContain(password);
    assertThat(
            b.call(
                    "POST",
                    "/auth/register",
                    Map.of("email", email, "password", password, "display_name", "Other"),
                    true)
                .statusCode())
        .isEqualTo(409);
    var invalid =
        b.call(
            "POST",
            "/auth/register",
            Map.of("email", "not-email", "password", "tiny", "display_name", "X"),
            true);
    assertThat(invalid.statusCode()).isEqualTo(400);
    assertThat(b.json(invalid).get("message").asText()).isEqualTo("Please check your information.");
    assertThat(b.json(invalid).path("field_errors").path("email").asText())
        .isEqualTo("Invalid email address.");
    assertThat(
            b.call(
                    "POST",
                    "/auth/register",
                    Map.of(
                        "email",
                        b.email(),
                        "password",
                        password,
                        "display_name",
                        "User",
                        "role",
                        "ADMIN"),
                    true)
                .statusCode())
        .isEqualTo(400);
  }

  @Test
  void csrfRotationCookieSessionLogoutAndExpiry() throws Exception {
    var b = new Browser();
    String email = b.register();
    String before = b.cookies.getCookieStore().getCookies().getFirst().getValue();
    assertThat(
            b.call("POST", "/auth/login", Map.of("email", email, "password", password), false)
                .statusCode())
        .isEqualTo(403);
    var wrong = b.call("POST", "/auth/login", Map.of("email", email, "password", "wrong"), true);
    assertThat(wrong.statusCode()).isEqualTo(401);
    assertThat(b.json(wrong).get("code").asText()).isEqualTo("INVALID_CREDENTIALS");
    assertThat(b.json(wrong).get("message").asText()).isEqualTo("Incorrect email or password.");
    var login = b.call("POST", "/auth/login", Map.of("email", email, "password", password), true);
    assertThat(login.statusCode()).isEqualTo(200);
    assertThat(login.headers().firstValue("set-cookie").orElseThrow())
        .contains("HttpOnly", "SameSite=Lax", "Path=/");
    assertThat(b.cookies.getCookieStore().getCookies().getFirst().getValue()).isNotEqualTo(before);
    assertThat(b.json(login).get("workspace").isNull()).isTrue();
    assertThat(b.call("POST", "/workspace", Map.of("name", "Old token"), true).statusCode())
        .isEqualTo(403);
    b.csrf();
    assertThat(b.call("GET", "/auth/me", null, false).statusCode()).isEqualTo(200);
    var other = new Browser();
    other.login(email);
    assertThat(b.call("POST", "/auth/logout", null, true).statusCode()).isEqualTo(204);
    assertThat(b.call("GET", "/auth/me", null, false).statusCode()).isEqualTo(401);
    assertThat(other.call("GET", "/auth/me", null, false).statusCode()).isEqualTo(200);
    b.csrf();
    assertThat(b.call("POST", "/auth/logout", null, true).statusCode()).isEqualTo(204);
    String encoded = other.cookies.getCookieStore().getCookies().getFirst().getValue();
    String id =
        new String(Base64.getDecoder().decode(encoded), java.nio.charset.StandardCharsets.UTF_8);
    jdbc.sql("UPDATE app.spring_session SET expiry_time=0,last_access_time=0 WHERE session_id=:id")
        .param("id", id)
        .update();
    assertThat(other.call("GET", "/auth/me", null, false).statusCode()).isEqualTo(401);
  }

  @Test
  void concurrentRegistrationHasSingleWinner() throws Exception {
    var a = new Browser();
    var b = new Browser();
    a.csrf();
    b.csrf();
    String email = a.email();
    var body = Map.of("email", email, "password", password, "display_name", "Concurrent");
    try (var executor = Executors.newFixedThreadPool(2)) {
      var start = new CountDownLatch(1);
      var one =
          executor.submit(
              () -> {
                start.await();
                return a.call("POST", "/auth/register", body, true).statusCode();
              });
      var two =
          executor.submit(
              () -> {
                start.await();
                return b.call("POST", "/auth/register", body, true).statusCode();
              });
      start.countDown();
      assertThat(List.of(one.get(), two.get())).containsExactlyInAnyOrder(201, 409);
    }
  }

  @Test
  void displayNameCanBeChangedButEmailStaysFixed() throws Exception {
    var b = new Browser();
    String email = b.register();
    b.login(email);
    var renamed = b.call("PUT", "/auth/me", Map.of("display_name", "  New Name  "), true);
    assertThat(renamed.statusCode()).isEqualTo(200);
    assertThat(b.json(renamed).get("user").get("display_name").asText()).isEqualTo("New Name");
    assertThat(b.json(renamed).get("user").get("email").asText()).isEqualTo(email);
    assertThat(
            b.json(b.call("GET", "/auth/me", null, false)).get("user").get("display_name").asText())
        .isEqualTo("New Name");
    var tooShort = b.call("PUT", "/auth/me", Map.of("display_name", "x"), true);
    assertThat(tooShort.statusCode()).isEqualTo(400);
    assertThat(b.json(tooShort).get("field_errors").has("display_name")).isTrue();
    var unknown = b.call("PUT", "/auth/me", Map.of("email", "other@example.com"), true);
    assertThat(unknown.statusCode()).isEqualTo(400);
    assertThat(b.call("PUT", "/auth/me", Map.of("display_name", "No token"), false).statusCode())
        .isEqualTo(403);
    var anonymous = new Browser();
    anonymous.csrf();
    assertThat(anonymous.call("PUT", "/auth/me", Map.of("display_name", "Anon"), true).statusCode())
        .isEqualTo(401);
  }
}
