package vn.blueskypulse.backend.modules.authors.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.time.Instant;
import java.util.*;
import org.springframework.core.io.ClassPathResource;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsWindow;
import vn.blueskypulse.backend.modules.analytics.dto.SourceDescriptor;
import vn.blueskypulse.backend.modules.authors.domain.AuthorMetrics;
import vn.blueskypulse.backend.modules.authors.dto.AuthorAnalyticsDtos.*;

public final class FixtureAuthorDataSource implements AuthorDataSource {
  private static final long HOUR_SECONDS = 3600;

  public record Event(
      String id,
      String post_uri,
      String author_did,
      String actor_did,
      String type,
      String operation,
      Instant event_time,
      List<String> topics) {
    public Event {
      topics = List.copyOf(topics);
    }
  }

  public record Dataset(
      String id, Instant from, Instant to, Catalogue catalogue, List<Event> events) {}

  private final Dataset dataset;

  public FixtureAuthorDataSource(ObjectMapper mapper) {
    this(load(mapper));
  }

  public FixtureAuthorDataSource(Dataset input) {
    dataset =
        new Dataset(
            input.id(),
            input.from(),
            input.to(),
            new Catalogue(List.copyOf(input.catalogue().topics())),
            List.copyOf(input.events()));
    validateFixture();
  }

  public SourceDescriptor describe() {
    return new SourceDescriptor(true, dataset.id(), dataset.from(), dataset.to());
  }

  public Catalogue catalogue() {
    return dataset.catalogue();
  }

  public Ranking ranking(AuthorQuery query) {
    validateQuery(query);
    var rows =
        aggregateByRecipient(eligibleEvents(query)).entrySet().stream()
            .map(entry -> toRankingRow(entry.getKey(), entry.getValue()))
            .sorted(
                Comparator.comparingLong((Row row) -> metricValue(row, query.metric()))
                    .reversed()
                    .thenComparing(Row::author_did))
            .limit(query.topN())
            .toList();
    return new Ranking(query.topicId(), query.metric(), query.topN(), rows);
  }

  public Series series(AuthorQuery query) {
    validateQuery(query);
    var events = eligibleEvents(query);
    var metrics = aggregateByRecipient(events).get(query.authorDid());
    if (metrics == null)
      throw new ApiException(
          404,
          "AUTHOR_NOT_FOUND",
          "Author has no eligible activity in the selected topic and window.");
    var authorEvents =
        events.stream().filter(event -> event.author_did().equals(query.authorDid())).toList();
    return new Series(
        query.topicId(),
        query.authorDid(),
        new Totals(metrics.newPosts(), metrics.interactions(), metrics.distinctEngagers()),
        hourlyBuckets(query.window(), authorEvents));
  }

  private List<Bucket> hourlyBuckets(AnalyticsWindow window, List<Event> authorEvents) {
    var buckets = new ArrayList<Bucket>();
    for (Instant hour = window.firstBucketStart();
        hour.isBefore(window.to());
        hour = hour.plusSeconds(HOUR_SECONDS)) {
      Instant from = hour.isBefore(window.from()) ? window.from() : hour;
      Instant end = hour.plusSeconds(HOUR_SECONDS);
      Instant to = end.isAfter(window.to()) ? window.to() : end;
      var inBucket = authorEvents.stream().filter(event -> inWindow(event, from, to)).toList();
      long newPosts = inBucket.stream().filter(event -> event.type().equals("post")).count();
      boolean clipped = !from.equals(hour) || !to.equals(end);
      buckets.add(
          new Bucket(
              from,
              to,
              newPosts,
              inBucket.size() - newPosts,
              clipped,
              clipped ? "partial" : "complete"));
    }
    return List.copyOf(buckets);
  }

  private Map<String, AuthorMetrics> aggregateByRecipient(List<Event> events) {
    var counts = new HashMap<String, AuthorCounts>();
    for (var event : events)
      counts.computeIfAbsent(event.author_did(), ignored -> new AuthorCounts()).add(event);
    var result = new HashMap<String, AuthorMetrics>();
    counts.forEach((author, value) -> result.put(author, value.metrics()));
    return result;
  }

  private static final class AuthorCounts {
    private long newPosts;
    private long interactions;
    private final Set<String> engagers = new HashSet<>();

    void add(Event event) {
      if (event.type().equals("post")) newPosts++;
      else {
        interactions++;
        engagers.add(event.actor_did());
      }
    }

    AuthorMetrics metrics() {
      return new AuthorMetrics(newPosts, interactions, engagers.size());
    }
  }

  private Row toRankingRow(String author, AuthorMetrics counts) {
    return new Row(author, counts.newPosts(), counts.interactions(), counts.distinctEngagers());
  }

  private long metricValue(Row row, String metric) {
    return switch (metric) {
      case "new_post_count" -> row.new_post_count();
      case "distinct_engagers" -> row.distinct_engagers();
      case "interaction_count" -> row.interaction_count();
      default -> throw new IllegalArgumentException("Unsupported author metric");
    };
  }

  private List<Event> eligibleEvents(AuthorQuery query) {
    return dataset.events().stream()
        .filter(
            event ->
                event.operation().equals("create")
                    && inWindow(event, query.window().from(), query.window().to())
                    && event.topics().contains(query.topicId())
                    && (event.type().equals("post")
                        || !event.actor_did().equals(event.author_did())))
        .toList();
  }

  private boolean inWindow(Event event, Instant from, Instant to) {
    return !event.event_time().isBefore(from) && event.event_time().isBefore(to);
  }

  private void validateQuery(AuthorQuery query) {
    validateWindowBounds(query.window());
    if (catalogue().topics().stream().noneMatch(topic -> topic.id().equals(query.topicId())))
      throw new ApiException(404, "TOPIC_NOT_FOUND", "Topic not found.");
  }

  private void validateWindowBounds(AnalyticsWindow window) {
    var fieldErrors = new HashMap<String, String>();
    if (window.from().isBefore(dataset.from()))
      fieldErrors.put("from", "Choose a time on or after " + dataset.from() + ".");
    if (window.to().isAfter(dataset.to()))
      fieldErrors.put("to", "Choose a time on or before " + dataset.to() + ".");
    if (!fieldErrors.isEmpty())
      throw new ApiException(
          400,
          "FIXTURE_WINDOW_OUT_OF_RANGE",
          "The time window is outside the demo data range.",
          fieldErrors);
  }

  private void validateFixture() {
    if (dataset.id().isBlank() || !dataset.from().isBefore(dataset.to()))
      throw new IllegalStateException("Invalid author fixture bounds");
    validateEvents(validateTopics());
  }

  private Set<String> validateTopics() {
    var topics = new HashSet<String>();
    for (var topic : catalogue().topics())
      if (topic.id().isBlank() || topic.name().isBlank() || !topics.add(topic.id()))
        throw new IllegalStateException("Invalid author fixture catalogue");
    return topics;
  }

  private void validateEvents(Set<String> topics) {
    var eventIds = new HashSet<String>();
    var targetAuthors = new HashMap<String, String>();
    for (var event : dataset.events()) {
      String previousAuthor = targetAuthors.putIfAbsent(event.post_uri(), event.author_did());
      if (!eventIds.add(event.id())
          || (previousAuthor != null && !previousAuthor.equals(event.author_did())))
        throw new IllegalStateException("Invalid author fixture event");
      validateEvent(event, topics);
    }
  }

  private void validateEvent(Event event, Set<String> topics) {
    if (event.id().isBlank()
        || event.post_uri().isBlank()
        || !AuthorQuery.isDid(event.author_did())
        || !topics.containsAll(event.topics())
        || new HashSet<>(event.topics()).size() != event.topics().size()
        || !Set.of("post", "like", "repost", "reply", "quote").contains(event.type())
        || !Set.of("create", "update", "delete").contains(event.operation())
        || (!event.type().equals("post") && !AuthorQuery.isDid(event.actor_did()))
        || !inWindow(event, dataset.from(), dataset.to()))
      throw new IllegalStateException("Invalid author fixture event");
  }

  private static Dataset load(ObjectMapper mapper) {
    try (var input = new ClassPathResource("fixtures/authors-demo-v1.json").getInputStream()) {
      return mapper.readValue(input, Dataset.class);
    } catch (IOException failure) {
      throw new IllegalStateException("Invalid author fixture", failure);
    }
  }
}
