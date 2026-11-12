package vn.blueskypulse.backend.modules.watchlist.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.time.*;
import java.util.*;
import org.springframework.core.io.ClassPathResource;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsWindow;
import vn.blueskypulse.backend.modules.analytics.dto.SourceDescriptor;
import vn.blueskypulse.backend.modules.watchlist.dto.WatchlistAnalyticsDtos.*;

public final class FixtureWatchlistDataSource implements WatchlistDataSource {
  public record Match(String watchlist_id, List<String> matched_keywords) {}

  public record Post(
      String record_uri,
      String author_did,
      Instant event_time,
      String text,
      String lang,
      String operation,
      List<Match> matches) {}

  public record Dataset(
      String id, Instant from, Instant to, List<Watchlist> catalogue, List<Post> posts) {}

  private final Dataset dataset;

  public FixtureWatchlistDataSource(ObjectMapper mapper) {
    try (var stream = new ClassPathResource("fixtures/watchlist-demo-v1.json").getInputStream()) {
      dataset = mapper.readValue(stream, Dataset.class);
      validateFixture();
    } catch (IOException exception) {
      throw new IllegalStateException("Invalid watchlist fixture", exception);
    }
  }

  public SourceDescriptor describe() {
    return new SourceDescriptor(true, dataset.id(), dataset.from(), dataset.to());
  }

  public List<Watchlist> catalogue() {
    return dataset.catalogue().stream().sorted(Comparator.comparing(Watchlist::id)).toList();
  }

  private void validateFixture() {
    if (!dataset.from().isBefore(dataset.to()))
      throw new IllegalStateException("Invalid watchlist fixture bounds");
    Set<String> watchlistIds = validateCatalogue();
    var createUris = new HashSet<String>();
    for (Post post : dataset.posts()) {
      validatePost(post);
      if (post.operation().equals("create") && !createUris.add(post.record_uri()))
        throw new IllegalStateException("Duplicate fixture post create");
      validateStoredMatches(post.matches(), watchlistIds);
    }
  }

  private Set<String> validateCatalogue() {
    var watchlistIds = new HashSet<String>();
    for (Watchlist watchlist : dataset.catalogue()) {
      if (!watchlist.id().matches("[a-z][a-z0-9_-]{0,63}")
          || watchlist.name().isBlank()
          || !watchlistIds.add(watchlist.id()))
        throw new IllegalStateException("Invalid watchlist fixture catalogue");
    }
    return watchlistIds;
  }

  private void validatePost(Post post) {
    if (!Set.of("create", "update", "delete").contains(post.operation())
        || post.event_time().isBefore(dataset.from())
        || !post.event_time().isBefore(dataset.to())
        || post.author_did().isBlank())
      throw new IllegalStateException("Invalid watchlist fixture post");
  }

  private void validateStoredMatches(List<Match> matches, Set<String> watchlistIds) {
    var matchedIds = new HashSet<String>();
    for (Match match : matches) {
      if (!watchlistIds.contains(match.watchlist_id())
          || !matchedIds.add(match.watchlist_id())
          || match.matched_keywords().isEmpty()
          || match.matched_keywords().stream().anyMatch(String::isBlank))
        throw new IllegalStateException("Invalid stored watchlist match");
    }
  }

  private Watchlist requireWatchlist(WatchlistQuery query) {
    if (query.window().from().isBefore(dataset.from()) || query.window().to().isAfter(dataset.to()))
      throw new ApiException(
          400, "FIXTURE_WINDOW_OUT_OF_RANGE", "The time window is outside the demo data range.");
    return dataset.catalogue().stream()
        .filter(item -> item.id().equals(query.watchlistId()))
        .findFirst()
        .orElseThrow(() -> new ApiException(404, "WATCHLIST_NOT_FOUND", "Watchlist not found."));
  }

  private List<Post> matchingPosts(WatchlistQuery query) {
    return dataset.posts().stream()
        .filter(
            post ->
                post.operation().equals("create")
                    && !post.event_time().isBefore(query.window().from())
                    && post.event_time().isBefore(query.window().to())
                    && post.matches().stream()
                        .anyMatch(match -> match.watchlist_id().equals(query.watchlistId())))
        .toList();
  }

  public Series series(WatchlistQuery query) {
    Watchlist watchlist = requireWatchlist(query);
    List<Post> posts = matchingPosts(query);
    var buckets = new ArrayList<Bucket>();
    var window = query.window();
    for (Instant start = window.firstBucketStart();
        start.isBefore(window.to());
        start = start.plusSeconds(window.bucketSeconds())) {
      buckets.add(createMentionBucket(window, start, posts));
    }
    return new Series(
        watchlist,
        (long) posts.size(),
        buckets.stream().anyMatch(Bucket::clipped) ? "partial" : "complete",
        List.copyOf(buckets));
  }

  private Bucket createMentionBucket(AnalyticsWindow window, Instant start, List<Post> posts) {
    Instant end = start.plusSeconds(window.bucketSeconds());
    Instant from = start.isBefore(window.from()) ? window.from() : start;
    Instant to = end.isAfter(window.to()) ? window.to() : end;
    boolean clipped = !from.equals(start) || !to.equals(end);
    long count =
        posts.stream()
            .filter(post -> !post.event_time().isBefore(from) && post.event_time().isBefore(to))
            .count();
    return new Bucket(from, to, count, clipped ? "partial" : "complete", clipped);
  }

  public Evidence evidence(WatchlistQuery query) {
    requireWatchlist(query);
    List<Post> posts =
        matchingPosts(query).stream()
            .sorted(
                Comparator.comparing(Post::event_time).reversed().thenComparing(Post::record_uri))
            .toList();
    var items =
        posts.stream()
            .skip(query.offset())
            .limit(query.limit())
            .map(post -> createEvidencePost(post, query.watchlistId()))
            .toList();
    return new Evidence(
        items,
        posts.size(),
        query.offset(),
        query.limit(),
        query.offset() + items.size() < posts.size());
  }

  private EvidencePost createEvidencePost(Post post, String watchlistId) {
    List<String> keywords =
        post.matches().stream()
            .filter(match -> match.watchlist_id().equals(watchlistId))
            .findFirst()
            .orElseThrow()
            .matched_keywords();
    return new EvidencePost(
        post.record_uri(),
        post.author_did(),
        post.event_time(),
        post.text(),
        post.lang(),
        List.copyOf(keywords));
  }
}
