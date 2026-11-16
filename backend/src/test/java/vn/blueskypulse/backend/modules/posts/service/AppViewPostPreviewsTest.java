package vn.blueskypulse.backend.modules.posts.service;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

class AppViewPostPreviewsTest {
  private static final String FOUND = "at://did:plc:a/app.bsky.feed.post/1";
  private static final String GONE = "at://did:plc:a/app.bsky.feed.post/2";

  /** A clock the test moves forward. */
  private static final class MovingClock extends Clock {
    Instant now = Instant.parse("2026-11-16T00:00:00Z");

    @Override
    public java.time.ZoneId getZone() {
      return ZoneOffset.UTC;
    }

    @Override
    public Clock withZone(java.time.ZoneId zone) {
      return this;
    }

    @Override
    public Instant instant() {
      return now;
    }
  }

  private final AtomicInteger calls = new AtomicInteger();
  private final List<String> queries = new ArrayList<>();
  private final AtomicReference<Integer> status = new AtomicReference<>(200);
  private final MovingClock clock = new MovingClock();
  private HttpServer server;

  private AppViewPostPreviews previews(String url) {
    return new AppViewPostPreviews(
        url, Duration.ofSeconds(2), Duration.ofMinutes(10), new ObjectMapper(), clock);
  }

  private AppViewPostPreviews start() throws Exception {
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/xrpc/app.bsky.feed.getPosts",
        exchange -> {
          calls.incrementAndGet();
          queries.add(exchange.getRequestURI().getRawQuery());
          byte[] body =
              ("{\"posts\":[{\"uri\":\""
                      + FOUND
                      + "\",\"author\":{\"did\":\"did:plc:a\",\"handle\":\"ann.test\","
                      + "\"displayName\":\"\"},\"record\":{\"text\":\"hello\","
                      + "\"createdAt\":\"2026-11-09T08:00:00.000Z\"}}]}")
                  .getBytes(StandardCharsets.UTF_8);
          exchange.sendResponseHeaders(status.get(), status.get() == 200 ? body.length : -1);
          if (status.get() == 200) exchange.getResponseBody().write(body);
          exchange.close();
        });
    server.start();
    return previews("http://127.0.0.1:" + server.getAddress().getPort() + "/");
  }

  @AfterEach
  void stop() {
    if (server != null) server.stop(0);
  }

  @Test
  void resolvesFoundPostsAndLeavesOutPostsTheAppViewNoLongerReturns() throws Exception {
    var result = start().load(List.of(FOUND, GONE));

    assertThat(result).containsOnlyKeys(FOUND);
    var preview = result.get(FOUND);
    assertThat(preview.author_did()).isEqualTo("did:plc:a");
    assertThat(preview.handle()).isEqualTo("ann.test");
    assertThat(preview.display_name()).isNull();
    assertThat(preview.text()).isEqualTo("hello");
    assertThat(preview.post_created_at()).isEqualTo(Instant.parse("2026-11-09T08:00:00Z"));
    assertThat(queries.get(0)).contains("uris=at%3A%2F%2Fdid%3Aplc%3Aa%2Fapp.bsky.feed.post%2F1");
  }

  @Test
  void answersFromTheCacheUntilItExpires() throws Exception {
    var previews = start();
    previews.load(List.of(FOUND, GONE));

    assertThat(previews.load(List.of(FOUND, GONE))).containsOnlyKeys(FOUND);
    assertThat(calls).hasValue(1);

    clock.now = clock.now.plus(Duration.ofMinutes(11));
    previews.load(List.of(FOUND));
    assertThat(calls).hasValue(2);
  }

  @Test
  void splitsMoreThan25UrisAcrossCalls() throws Exception {
    var uris = new ArrayList<String>();
    for (int index = 0; index < 30; index++)
      uris.add("at://did:plc:a/app.bsky.feed.post/p" + index);

    start().load(uris);

    assertThat(calls).hasValue(2);
  }

  @Test
  void aFailedCallGivesNoPreviewsAndPausesFurtherCalls() throws Exception {
    status.set(500);
    var previews = start();

    assertThat(previews.load(List.of(FOUND))).isEmpty();
    assertThat(previews.load(List.of(FOUND))).isEmpty();
    assertThat(calls).hasValue(1);

    status.set(200);
    clock.now = clock.now.plus(Duration.ofSeconds(31));
    assertThat(previews.load(List.of(FOUND))).containsOnlyKeys(FOUND);
    assertThat(calls).hasValue(2);
  }

  @Test
  void aBlankUrlTurnsTheLookupOff() {
    assertThat(previews(" ").load(List.of(FOUND))).isEmpty();
  }
}
