package vn.blueskypulse.backend.modules.analytics.clickhouse;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import vn.blueskypulse.backend.common.exception.ApiException;

class HttpClickHouseClientTest {
  private record Received(String query, String user, String key, String body) {}

  private HttpServer server;
  private final AtomicReference<Received> received = new AtomicReference<>();
  private volatile int status = 200;
  private volatile String reply = "";
  private volatile long delayMillis = 0;

  @BeforeEach
  void start() throws Exception {
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext("/", this::answer);
    server.start();
  }

  @AfterEach
  void stop() {
    server.stop(0);
  }

  private void answer(HttpExchange exchange) throws java.io.IOException {
    received.set(
        new Received(
            exchange.getRequestURI().getRawQuery(),
            exchange.getRequestHeaders().getFirst("X-ClickHouse-User"),
            exchange.getRequestHeaders().getFirst("X-ClickHouse-Key"),
            new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8)));
    try {
      Thread.sleep(delayMillis);
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
    }
    byte[] body = reply.getBytes(StandardCharsets.UTF_8);
    exchange.sendResponseHeaders(status, body.length);
    exchange.getResponseBody().write(body);
    exchange.close();
  }

  private HttpClickHouseClient client(String url, Duration queryTimeout) {
    return new HttpClickHouseClient(
        new ClickHouseSettings(
            url, "bluesky", "reader", "secret", Duration.ofSeconds(2), queryTimeout),
        new ObjectMapper());
  }

  private HttpClickHouseClient client() {
    return client("http://127.0.0.1:" + server.getAddress().getPort() + "/", Duration.ofSeconds(5));
  }

  @Test
  void sendsValuesAsNamedParametersAndReadsOneRowPerLine() {
    reply = "{\"label\":\"tech\",\"posts\":\"12\"}\n{\"label\":\"ai & ml\",\"posts\":\"0\"}\n";
    var parameters = new LinkedHashMap<String, String>();
    parameters.put("date_from", "2026-11-01 00:00:00");
    parameters.put("label", "ai & ml'; DROP");

    var rows = client().query("SELECT 1 WHERE x = {label:String}", parameters);

    assertThat(rows).hasSize(2);
    assertThat(rows.get(0).get("posts").asLong()).isEqualTo(12);
    assertThat(rows.get(1).get("label").asText()).isEqualTo("ai & ml");
    var request = received.get();
    assertThat(request.query())
        .isEqualTo(
            "database=bluesky&param_date_from=2026-11-01+00%3A00%3A00"
                + "&param_label=ai+%26+ml%27%3B+DROP");
    assertThat(request.user()).isEqualTo("reader");
    assertThat(request.key()).isEqualTo("secret");
    assertThat(request.body()).isEqualTo("SELECT 1 WHERE x = {label:String}\nFORMAT JSONEachRow");
  }

  @Test
  void returnsNoRowsForAnEmptyResult() {
    assertThat(client().query("SELECT 1 WHERE 0", Map.of())).isEmpty();
  }

  @Test
  void reportsTheSourceUnavailableWithoutLeakingTheServerError() {
    status = 500;
    reply = "Code: 60. DB::Exception: Table bluesky.missing does not exist";
    assertUnavailable(() -> client().query("SELECT 1", Map.of()));
  }

  @Test
  void reportsTheSourceUnavailableOnTimeout() {
    delayMillis = 1500;
    var slow = client("http://127.0.0.1:" + server.getAddress().getPort(), Duration.ofMillis(200));
    assertUnavailable(() -> slow.query("SELECT sleep(3)", Map.of()));
  }

  @Test
  void reportsTheSourceUnavailableOnAnUnreadableRow() {
    reply = "{\"label\":\"tech\"}\nCode: 241. DB::Exception: Memory limit exceeded\n";
    assertUnavailable(() -> client().query("SELECT 1", Map.of()));
  }

  @Test
  void isNotConnectedWithoutAUrl() {
    assertThatThrownBy(() -> client("  ", Duration.ofSeconds(1)).query("SELECT 1", Map.of()))
        .isInstanceOfSatisfying(
            ApiException.class,
            failure -> {
              assertThat(failure.status()).isEqualTo(409);
              assertThat(failure.code()).isEqualTo("SOURCE_NOT_CONNECTED");
            });
    assertThat(received.get()).isNull();
  }

  @Test
  void rejectsParameterNamesThatCouldAlterTheRequest() {
    assertThatThrownBy(() -> client().query("SELECT 1", Map.of("a&database", "x")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThat(received.get()).isNull();
  }

  private static void assertUnavailable(
      org.assertj.core.api.ThrowableAssert.ThrowingCallable call) {
    assertThatThrownBy(call)
        .isInstanceOfSatisfying(
            ApiException.class,
            failure -> {
              assertThat(failure.status()).isEqualTo(503);
              assertThat(failure.code()).isEqualTo("SOURCE_UNAVAILABLE");
              assertThat(failure.getMessage()).doesNotContain("DB::Exception");
            });
  }
}
