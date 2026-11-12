package vn.blueskypulse.backend.modules.languages.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.time.Instant;
import java.util.*;
import org.springframework.core.io.ClassPathResource;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsWindow;
import vn.blueskypulse.backend.modules.analytics.dto.SourceDescriptor;
import vn.blueskypulse.backend.modules.languages.domain.LanguageMetrics;
import vn.blueskypulse.backend.modules.languages.dto.LanguageAnalyticsDtos.*;

public final class FixtureLanguageDataSource implements LanguageDataSource {
  private static final long HOUR_SECONDS = 3600;

  public record Event(
      String id,
      String post_uri,
      String author_did,
      String actor_did,
      String lang,
      String type,
      String operation,
      Instant event_time,
      List<String> topics,
      List<String> hashtags) {
    public Event {
      topics = List.copyOf(topics);
      hashtags = List.copyOf(hashtags);
    }

    String language() {
      return lang == null || lang.isBlank() ? "unknown" : lang;
    }
  }

  public record Dataset(
      String id, Instant from, Instant to, Catalogue catalogue, List<Event> events) {}

  private record HourRange(Instant from, Instant to, boolean clipped) {}

  private record TargetIdentity(String language, String authorDid) {}

  private final Dataset dataset;

  public FixtureLanguageDataSource(ObjectMapper mapper) {
    this(loadFixture(mapper));
  }

  public FixtureLanguageDataSource(Dataset input) {
    dataset =
        new Dataset(
            input.id(),
            input.from(),
            input.to(),
            new Catalogue(
                List.copyOf(input.catalogue().languages()),
                List.copyOf(input.catalogue().topics())),
            List.copyOf(input.events()));
    validateFixture();
  }

  public SourceDescriptor describe() {
    return new SourceDescriptor(true, dataset.id(), dataset.from(), dataset.to());
  }

  public Catalogue catalogue() {
    return dataset.catalogue();
  }

  public Comparison compare(LanguageQuery query) {
    validateQuery(query);
    var events = matchingEvents(query);
    var allRows =
        catalogue().languages().stream()
            .map(
                language ->
                    toMetricsRow(language.code(), countLanguageMetrics(language.code(), events)))
            .toList();
    var selectedRows =
        allRows.stream()
            .filter(row -> query.langs().contains(row.lang()))
            .sorted(
                Comparator.comparingLong(Row::interaction_count)
                    .reversed()
                    .thenComparing(Row::lang))
            .toList();
    return new Comparison(
        scope(query),
        selectedRows,
        unknownShare(allRows),
        null,
        query.scope().equals("topic") ? "unsupported_for_topic" : "select_language");
  }

  public Series series(LanguageQuery query) {
    validateQuery(query);
    var events = matchingEvents(query);
    var ranges = hourlyRanges(query.window());
    var series =
        query.langs().stream()
            .map(
                lang -> {
                  var languageEvents =
                      events.stream().filter(event -> event.language().equals(lang)).toList();
                  var buckets =
                      ranges.stream()
                          .map(range -> countBucketActivity(range, languageEvents))
                          .toList();
                  return new LanguageSeries(lang, buckets);
                })
            .toList();
    return new Series(scope(query), series);
  }

  public TopHashtags topHashtags(LanguageQuery query) {
    validateQuery(query);
    String lang = query.langs().getFirst();
    if (query.scope().equals("topic"))
      return new TopHashtags(scope(query), lang, null, "unsupported_for_topic");
    var tags =
        activePostsByHashtag(query).entrySet().stream()
            .map(entry -> new Hashtag(entry.getKey(), entry.getValue().size()))
            .sorted(
                Comparator.comparingLong(Hashtag::active_post_count)
                    .reversed()
                    .thenComparing(Hashtag::hashtag))
            .limit(query.topN())
            .toList();
    return new TopHashtags(scope(query), lang, tags, "ready");
  }

  private UnknownShare unknownShare(List<Row> allRows) {
    long allLanguagePosts = 0;
    long unknownPosts = 0;
    // This denominator includes every source language, before selecting displayed rows.
    for (var row : allRows) {
      allLanguagePosts = LanguageMetrics.safeSum(allLanguagePosts, row.active_post_count());
      if (row.lang().equals("unknown")) unknownPosts = row.active_post_count();
    }
    return new UnknownShare(
        unknownPosts,
        allLanguagePosts,
        allLanguagePosts == 0 ? null : (double) unknownPosts / allLanguagePosts);
  }

  private LanguageMetrics countLanguageMetrics(String lang, List<Event> events) {
    var activePosts = new HashSet<String>();
    var activeAuthors = new HashSet<String>();
    var respondedPosts = new HashSet<String>();
    long newPosts = 0;
    long interactions = 0;
    for (var event : events) {
      if (!event.language().equals(lang)) continue;
      activePosts.add(event.post_uri());
      activeAuthors.add(event.author_did());
      if (event.type().equals("post")) newPosts++;
      else interactions++;
      if (Set.of("reply", "quote").contains(event.type())) respondedPosts.add(event.post_uri());
    }
    return new LanguageMetrics(
        newPosts, activePosts.size(), activeAuthors.size(), interactions, respondedPosts.size());
  }

  private Row toMetricsRow(String lang, LanguageMetrics counts) {
    return new Row(
        lang,
        counts.newPosts(),
        counts.activePosts(),
        counts.activeAuthors(),
        counts.interactions(),
        counts.respondedPosts(),
        counts.average(),
        counts.responseRate(),
        counts.activePosts() == 0 ? "no_activity" : "observed");
  }

  private List<HourRange> hourlyRanges(AnalyticsWindow window) {
    var ranges = new ArrayList<HourRange>();
    for (Instant hour = window.firstBucketStart();
        hour.isBefore(window.to());
        hour = hour.plusSeconds(HOUR_SECONDS)) {
      Instant end = hour.plusSeconds(HOUR_SECONDS);
      Instant from = hour.isBefore(window.from()) ? window.from() : hour;
      Instant to = end.isAfter(window.to()) ? window.to() : end;
      ranges.add(new HourRange(from, to, !from.equals(hour) || !to.equals(end)));
    }
    return List.copyOf(ranges);
  }

  private Bucket countBucketActivity(HourRange range, List<Event> events) {
    var inBucket =
        events.stream().filter(event -> inWindow(event, range.from(), range.to())).toList();
    long newPosts = inBucket.stream().filter(event -> event.type().equals("post")).count();
    return new Bucket(
        range.from(),
        range.to(),
        newPosts,
        inBucket.size() - newPosts,
        range.clipped(),
        range.clipped() ? "partial" : "complete");
  }

  private Map<String, Set<String>> activePostsByHashtag(LanguageQuery query) {
    var postsByHashtag = new HashMap<String, Set<String>>();
    for (var event : matchingEvents(query)) {
      if (!event.language().equals(query.langs().getFirst())) continue;
      for (String hashtag : event.hashtags())
        postsByHashtag.computeIfAbsent(hashtag, ignored -> new HashSet<>()).add(event.post_uri());
    }
    return postsByHashtag;
  }

  private List<Event> matchingEvents(LanguageQuery query) {
    return dataset.events().stream()
        .filter(
            event ->
                event.operation().equals("create")
                    && inWindow(event, query.window().from(), query.window().to())
                    && (query.scope().equals("all") || event.topics().contains(query.label())))
        .toList();
  }

  private boolean inWindow(Event event, Instant from, Instant to) {
    return !event.event_time().isBefore(from) && event.event_time().isBefore(to);
  }

  private Scope scope(LanguageQuery query) {
    return new Scope(query.scope(), query.label());
  }

  private void validateQuery(LanguageQuery query) {
    if (query.window().from().isBefore(dataset.from()) || query.window().to().isAfter(dataset.to()))
      throw new ApiException(
          400, "FIXTURE_WINDOW_OUT_OF_RANGE", "The time window is outside the demo data range.");
    if (query.scope().equals("topic")
        && catalogue().topics().stream().noneMatch(topic -> topic.id().equals(query.label())))
      throw new ApiException(404, "TOPIC_NOT_FOUND", "Topic not found.");
    for (String lang : query.langs())
      if (catalogue().languages().stream().noneMatch(language -> language.code().equals(lang)))
        throw new ApiException(404, "LANGUAGE_NOT_FOUND", "Language not found.");
  }

  private static Dataset loadFixture(ObjectMapper mapper) {
    try (var stream = new ClassPathResource("fixtures/language-demo-v1.json").getInputStream()) {
      return mapper.readValue(stream, Dataset.class);
    } catch (IOException exception) {
      throw new IllegalStateException("Invalid language fixture", exception);
    }
  }

  private void validateFixture() {
    if (!dataset.from().isBefore(dataset.to()) || dataset.id().isBlank())
      throw new IllegalStateException("Invalid fixture bounds");
    validateEvents(validateLanguages(), validateTopics());
  }

  private Set<String> validateLanguages() {
    var languages = new HashSet<String>();
    for (var language : catalogue().languages())
      if (!language.code().matches("[a-z]{2,3}|unknown")
          || language.name().isBlank()
          || !languages.add(language.code()))
        throw new IllegalStateException("Invalid fixture language catalogue");
    return languages;
  }

  private Set<String> validateTopics() {
    var topics = new HashSet<String>();
    for (var topic : catalogue().topics())
      if (topic.id().isBlank() || topic.name().isBlank() || !topics.add(topic.id()))
        throw new IllegalStateException("Invalid fixture topics");
    return topics;
  }

  private void validateEvents(Set<String> languages, Set<String> topics) {
    var eventIds = new HashSet<String>();
    var targets = new HashMap<String, TargetIdentity>();
    for (var event : dataset.events()) {
      var identity = new TargetIdentity(event.language(), event.author_did());
      var previous = targets.putIfAbsent(event.post_uri(), identity);
      if (!eventIds.add(event.id()) || (previous != null && !previous.equals(identity)))
        throw new IllegalStateException("Invalid fixture language event");
      validateEvent(event, languages, topics);
    }
  }

  private void validateEvent(Event event, Set<String> languages, Set<String> topics) {
    if (event.id().isBlank()
        || event.post_uri().isBlank()
        || event.author_did().isBlank()
        || !languages.contains(event.language())
        || !topics.containsAll(event.topics())
        || event.hashtags().stream().anyMatch(String::isBlank)
        || !Set.of("post", "like", "repost", "reply", "quote").contains(event.type())
        || !Set.of("create", "update", "delete").contains(event.operation())
        || (!event.type().equals("post")
            && (event.lang() == null
                || event.lang().isBlank()
                || event.actor_did() == null
                || event.actor_did().isBlank()))
        || !inWindow(event, dataset.from(), dataset.to()))
      throw new IllegalStateException("Invalid fixture language event");
  }
}
