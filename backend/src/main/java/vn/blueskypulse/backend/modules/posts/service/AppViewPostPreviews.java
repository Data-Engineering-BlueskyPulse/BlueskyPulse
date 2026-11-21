package vn.blueskypulse.backend.modules.posts.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import vn.blueskypulse.backend.modules.posts.dto.TopPostsDtos.Preview;

/**
 * Resolves post previews through the public Bluesky AppView ({@code app.bsky.feed.getPosts}, no
 * token). Results are cached, including "no longer exists", so a ranking that is reloaded often
 * does not call out each time. A failed call is not cached; calls pause for a short while so a slow
 * AppView cannot slow every request, and the previews are then simply missing.
 */
@Component
public class AppViewPostPreviews implements PostPreviews {
  private static final Logger log = LoggerFactory.getLogger(AppViewPostPreviews.class);
  private static final int MAX_URIS_PER_CALL = 25;
  private static final int MAX_CACHED_POSTS = 2000;
  private static final Duration PAUSE_AFTER_FAILURE = Duration.ofSeconds(30);

  /** A resolved preview, or {@code null} when the AppView no longer returns the post. */
  private record Cached(Preview preview, Instant at) {}

  private final String baseUrl;
  private final Duration timeout;
  private final Duration cacheTtl;
  private final ObjectMapper mapper;
  private final Clock clock;
  private final HttpClient http;
  private final Map<String, Cached> cache =
      new LinkedHashMap<>(256, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Cached> eldest) {
          return size() > MAX_CACHED_POSTS;
        }
      };
  private volatile Instant pausedUntil = Instant.MIN;

  public AppViewPostPreviews(
      @Value("${app.appview.url:https://public.api.bsky.app}") String url,
      @Value("${app.appview.timeout:4s}") Duration timeout,
      @Value("${app.appview.cache-ttl:10m}") Duration cacheTtl,
      ObjectMapper mapper,
      Clock clock) {
    this.baseUrl = url.strip().replaceAll("/+$", "");
    this.timeout = timeout;
    this.cacheTtl = cacheTtl;
    this.mapper = mapper;
    this.clock = clock;
    this.http = HttpClient.newBuilder().connectTimeout(timeout).build();
  }

  @Override
  public Map<String, Preview> load(List<String> uris) {
    var found = new HashMap<String, Preview>();
    var missing = new ArrayList<String>();
    Instant now = clock.instant();
    synchronized (cache) {
      for (String uri : uris) {
        Cached cached = cache.get(uri);
        if (cached == null || cached.at().plus(cacheTtl).isBefore(now)) missing.add(uri);
        else if (cached.preview() != null) found.put(uri, cached.preview());
      }
    }
    if (missing.isEmpty() || baseUrl.isEmpty() || now.isBefore(pausedUntil)) return found;
    for (int from = 0; from < missing.size(); from += MAX_URIS_PER_CALL)
      if (!fetch(missing.subList(from, Math.min(from + MAX_URIS_PER_CALL, missing.size())), found))
        break;
    return found;
  }

  /** Asks the AppView for one batch; false when it failed and the remaining batches are skipped. */
  private boolean fetch(List<String> batch, Map<String, Preview> found) {
    var query = new StringBuilder();
    for (String uri : batch)
      query
          .append(query.length() == 0 ? "" : "&")
          .append("uris=")
          .append(URLEncoder.encode(uri, StandardCharsets.UTF_8));
    var request =
        HttpRequest.newBuilder(URI.create(baseUrl + "/xrpc/app.bsky.feed.getPosts?" + query))
            .timeout(timeout)
            .header("Accept", "application/json")
            .header("User-Agent", "BlueskyPulse-backend")
            .GET()
            .build();
    try {
      var response = http.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
      if (response.statusCode() != 200) {
        log.warn("AppView getPosts failed with HTTP {}", response.statusCode());
        return pause();
      }
      JsonNode posts = mapper.readTree(response.body()).path("posts");
      if (!posts.isArray()) return pause();
      var resolved = new HashMap<String, Preview>();
      for (JsonNode post : posts) resolved.put(post.path("uri").asText(), preview(post));
      Instant now = clock.instant();
      synchronized (cache) {
        for (String uri : batch) cache.put(uri, new Cached(resolved.get(uri), now));
      }
      batch.forEach(
          uri -> {
            if (resolved.get(uri) != null) found.put(uri, resolved.get(uri));
          });
      return true;
    } catch (IOException failure) {
      log.warn("AppView getPosts failed: {}", failure.toString());
      return pause();
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
      return false;
    }
  }

  private boolean pause() {
    pausedUntil = clock.instant().plus(PAUSE_AFTER_FAILURE);
    return false;
  }

  private static Preview preview(JsonNode post) {
    JsonNode author = post.path("author");
    return new Preview(
        blankToNull(author.path("did").asText(null)),
        blankToNull(author.path("displayName").asText(null)),
        blankToNull(author.path("handle").asText(null)),
        blankToNull(post.path("record").path("text").asText(null)),
        createdAt(post.path("record").path("createdAt").asText(null)));
  }

  private static Instant createdAt(String value) {
    try {
      return value == null ? null : OffsetDateTime.parse(value).toInstant();
    } catch (DateTimeParseException invalid) {
      return null;
    }
  }

  private static String blankToNull(String value) {
    return value == null || value.isBlank() ? null : value;
  }
}
