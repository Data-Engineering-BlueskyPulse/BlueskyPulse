package vn.blueskypulse.backend.modules.posts.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.time.Instant;
import java.util.*;
import org.springframework.core.io.ClassPathResource;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.analytics.dto.SourceDescriptor;
import vn.blueskypulse.backend.modules.posts.dto.TopPostsDtos.*;

public final class FixtureTopPostsDataSource implements TopPostsDataSource {
  public record Subject(String subject_uri, Preview preview, List<String> current_topic_ids) {}

  public record Interaction(
      String event_uri,
      String subject_uri,
      String actor_did,
      String type,
      Instant event_time,
      String operation,
      List<String> subject_topic_ids,
      List<String> subject_hashtags) {}

  public record Dataset(
      String id,
      Instant from,
      Instant to,
      Catalogue catalogue,
      List<Subject> subjects,
      List<Interaction> interactions) {}

  private final Dataset dataset;
  private final Map<String, Subject> subjects;

  public FixtureTopPostsDataSource(ObjectMapper mapper) {
    this(loadFixture(mapper));
  }

  public FixtureTopPostsDataSource(Dataset dataset) {
    this.dataset = dataset;
    validateFixture();
    var indexed = new HashMap<String, Subject>();
    dataset.subjects().forEach(subject -> indexed.put(subject.subject_uri(), subject));
    subjects = Map.copyOf(indexed);
  }

  private static Dataset loadFixture(ObjectMapper mapper) {
    try (var stream = new ClassPathResource("fixtures/top-posts-demo-v1.json").getInputStream()) {
      return mapper.readValue(stream, Dataset.class);
    } catch (IOException exception) {
      throw new IllegalStateException("Invalid top posts fixture", exception);
    }
  }

  public SourceDescriptor describe() {
    return new SourceDescriptor(true, dataset.id(), dataset.from(), dataset.to());
  }

  public Catalogue catalogue() {
    return dataset.catalogue();
  }

  public Ranking ranking(TopPostsQuery query) {
    return new Ranking(
        new Scope(query.scope(), query.label()),
        query.weights(),
        query.topN(),
        rankCandidates(query).stream().limit(query.topN()).toList());
  }

  public Detail detail(TopPostsQuery query, String subjectUri) {
    RankedPost item =
        rankCandidates(query).stream()
            .filter(post -> post.subject_uri().equals(subjectUri))
            .findFirst()
            .orElseThrow(
                () ->
                    new ApiException(
                        404, "POST_NOT_FOUND", "Post not found in the selected window and scope."));
    return new Detail(
        new Scope(query.scope(), query.label()),
        query.weights(),
        item,
        query.weights().contributions(item.counts()));
  }

  private List<RankedPost> rankCandidates(TopPostsQuery query) {
    validateQuery(query);
    return countInteractions(query).entrySet().stream()
        .map(entry -> createRankedPost(entry, query.weights()))
        .sorted(
            Comparator.comparingLong(RankedPost::score)
                .reversed()
                .thenComparing(RankedPost::subject_uri))
        .toList();
  }

  private Map<String, Counts> countInteractions(TopPostsQuery query) {
    var counts = new HashMap<String, Counts>();
    dataset.interactions().stream()
        .filter(event -> matches(event, query))
        .forEach(
            event ->
                counts.compute(
                    event.subject_uri(),
                    (uri, current) ->
                        (current == null ? new Counts(0, 0, 0, 0) : current).add(event.type())));
    return counts;
  }

  private boolean matches(Interaction event, TopPostsQuery query) {
    if (!event.operation().equals("create")
        || event.event_time().isBefore(query.window().from())
        || !event.event_time().isBefore(query.window().to())) return false;
    return switch (query.scope()) {
      case "topic" -> event.subject_topic_ids().contains(query.label());
      case "hashtag" -> event.subject_hashtags().contains(query.label());
      default -> true;
    };
  }

  private RankedPost createRankedPost(Map.Entry<String, Counts> entry, Weights weights) {
    Counts counts = entry.getValue();
    Preview preview = subjects.get(entry.getKey()).preview();
    String status =
        preview == null
            ? "missing"
            : preview.text() == null || preview.handle() == null || preview.display_name() == null
                ? "partial"
                : "available";
    return new RankedPost(
        entry.getKey(),
        counts.likes(),
        counts.reposts(),
        counts.replies(),
        counts.quotes(),
        weights.contributions(counts).total(),
        status,
        preview);
  }

  private void validateQuery(TopPostsQuery query) {
    if (query.window().from().isBefore(dataset.from()) || query.window().to().isAfter(dataset.to()))
      throw new ApiException(
          400, "FIXTURE_WINDOW_OUT_OF_RANGE", "The time window is outside the demo data range.");
    if (!query.scope().equals("all")) {
      List<Label> labels =
          query.scope().equals("topic") ? catalogue().topics() : catalogue().hashtags();
      if (labels.stream().noneMatch(label -> label.id().equals(query.label())))
        throw new ApiException(404, "LABEL_NOT_FOUND", "Label not found.");
    }
  }

  private void validateFixture() {
    if (!dataset.from().isBefore(dataset.to()))
      throw new IllegalStateException("Invalid fixture bounds");
    Set<String> topicIds = validateCatalogueLabels(dataset.catalogue().topics());
    Set<String> hashtagIds = validateCatalogueLabels(dataset.catalogue().hashtags());
    Set<String> subjectIds = validateSubjects();
    validateInteractions(new FixtureReferences(subjectIds, topicIds, hashtagIds));
  }

  private Set<String> validateSubjects() {
    var subjectIds = new HashSet<String>();
    for (Subject subject : dataset.subjects()) {
      if (!TopPostsQuery.isPostUri(subject.subject_uri()) || !subjectIds.add(subject.subject_uri()))
        throw new IllegalStateException("Invalid fixture subject");
    }
    return subjectIds;
  }

  private record FixtureReferences(
      Set<String> subjects, Set<String> topics, Set<String> hashtags) {}

  private void validateInteractions(FixtureReferences references) {
    var eventIds = new HashSet<String>();
    for (Interaction event : dataset.interactions()) {
      if (!eventIds.add(event.event_uri())
          || !references.subjects().contains(event.subject_uri())
          || event.actor_did().isBlank()
          || !Set.of("like", "repost", "reply", "quote").contains(event.type())
          || !Set.of("create", "update", "delete").contains(event.operation())
          || event.event_time().isBefore(dataset.from())
          || !event.event_time().isBefore(dataset.to())
          || !hasValidLabels(event.subject_topic_ids(), references.topics())
          || !hasValidLabels(event.subject_hashtags(), references.hashtags()))
        throw new IllegalStateException("Invalid fixture interaction");
    }
  }

  private Set<String> validateCatalogueLabels(List<Label> labels) {
    var ids = new HashSet<String>();
    for (Label label : labels)
      if (label.id().isBlank() || label.name().isBlank() || !ids.add(label.id()))
        throw new IllegalStateException("Invalid fixture catalogue");
    return ids;
  }

  private boolean hasValidLabels(List<String> labels, Set<String> allowed) {
    return allowed.containsAll(labels) && new HashSet<>(labels).size() == labels.size();
  }
}
