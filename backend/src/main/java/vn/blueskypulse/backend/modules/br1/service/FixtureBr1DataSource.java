package vn.blueskypulse.backend.modules.br1.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.*;
import java.util.*;
import org.springframework.core.io.ClassPathResource;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.analytics.dto.SourceDescriptor;
import vn.blueskypulse.backend.modules.br1.dto.Br1Dtos.*;

public class FixtureBr1DataSource implements Br1DataSource {
  public record Dataset(
      String id,
      Instant from,
      Instant to,
      List<Label> topics,
      List<Label> hashtags,
      Map<String, List<Interval>> tracking,
      List<Post> posts) {}

  private final Dataset dataset;

  public FixtureBr1DataSource(ObjectMapper mapper) {
    try (var stream = new ClassPathResource("fixtures/br1-demo-v1.json").getInputStream()) {
      dataset = mapper.readValue(stream, Dataset.class);
      validateFixture();
    } catch (java.io.IOException e) {
      throw new IllegalStateException("Invalid BR1 fixture", e);
    }
  }

  private void validateFixture() {
    if (!dataset.from().isBefore(dataset.to())
        || dataset.posts().stream().map(Post::record_uri).distinct().count()
            != dataset.posts().size())
      throw new IllegalStateException("Invalid fixture bounds/URIs");
    for (var kind : List.of("topic", "hashtag")) {
      var ids = labels(kind).stream().map(Label::id).toList();
      if (new HashSet<>(ids).size() != ids.size())
        throw new IllegalStateException("Duplicate fixture label");
      for (var post : dataset.posts())
        if (!ids.containsAll(storedLabels(post, kind))
            || new HashSet<>(storedLabels(post, kind)).size() != storedLabels(post, kind).size())
          throw new IllegalStateException("Invalid stored fixture labels");
    }
    dataset
        .tracking()
        .forEach(
            (id, intervals) -> {
              if (dataset.hashtags().stream().noneMatch(label -> label.id().equals(id)))
                throw new IllegalStateException("Unknown tracked label");
              Instant last = null;
              for (var interval : intervals) {
                if (!interval.from().isBefore(interval.to())
                    || (last != null && interval.from().isBefore(last)))
                  throw new IllegalStateException("Invalid tracking intervals");
                last = interval.to();
              }
            });
  }

  public SourceDescriptor describe() {
    return new SourceDescriptor(true, dataset.id(), dataset.from(), dataset.to());
  }

  public List<Label> labels(String kind) {
    return List.copyOf(kind.equals("topic") ? dataset.topics() : dataset.hashtags());
  }

  private Label requireLabel(String kind, String id) {
    return labels(kind).stream()
        .filter(label -> label.id().equals(id))
        .findFirst()
        .orElseThrow(() -> new ApiException(404, "LABEL_NOT_FOUND", "Label not found."));
  }

  private void validateWindow(Br1Query query) {
    if (query.from().isBefore(dataset.from()) || query.to().isAfter(dataset.to()))
      throw new ApiException(
          400, "FIXTURE_WINDOW_OUT_OF_RANGE", "The time window is outside the demo data range.");
  }

  private List<String> storedLabels(Post post, String kind) {
    return kind.equals("topic") ? post.topic_ids() : post.hashtags();
  }

  private List<Interval> trackingIntervals(Br1Query query, String id) {
    return query.kind().equals("topic")
        ? List.of(new Interval(dataset.from(), dataset.to()))
        : dataset.tracking().getOrDefault(id, List.of());
  }

  private boolean matches(Post post, Br1Query query, String id, Instant from, Instant to) {
    return !post.event_time().isBefore(from)
        && post.event_time().isBefore(to)
        && storedLabels(post, query.kind()).contains(id)
        && trackingIntervals(query, id).stream()
            .anyMatch(
                interval ->
                    !post.event_time().isBefore(interval.from())
                        && post.event_time().isBefore(interval.to()));
  }

  public List<Series> series(Br1Query query, List<String> ids) {
    validateWindow(query);
    return ids.stream().map(id -> buildSeries(query, id)).toList();
  }

  private Series buildSeries(Br1Query query, String labelId) {
    String name = requireLabel(query.kind(), labelId).name();
    List<Bucket> buckets = buildBuckets(query, labelId);
    boolean hasTrackedBuckets = buckets.stream().anyMatch(bucket -> bucket.count() != null);
    Long total =
        hasTrackedBuckets
            ? buckets.stream()
                .filter(bucket -> bucket.count() != null)
                .mapToLong(Bucket::count)
                .sum()
            : null;
    String status =
        !hasTrackedBuckets
            ? "not_tracked"
            : buckets.stream().anyMatch(bucket -> !bucket.status().equals("complete"))
                ? "partial"
                : "complete";
    return new Series(labelId, name, total, status, buckets);
  }

  private List<Bucket> buildBuckets(Br1Query query, String labelId) {
    List<Bucket> buckets = new ArrayList<>();
    long bucketSeconds = query.bucket().equals("hour") ? 3600 : 60;
    Instant firstBucketStart =
        Instant.ofEpochSecond(
            Math.floorDiv(query.from().getEpochSecond(), bucketSeconds) * bucketSeconds);
    for (Instant bucketStart = firstBucketStart;
        bucketStart.isBefore(query.to());
        bucketStart = bucketStart.plusSeconds(bucketSeconds)) {
      buckets.add(buildBucket(query, labelId, bucketStart));
    }
    return List.copyOf(buckets);
  }

  private Bucket buildBucket(Br1Query query, String labelId, Instant bucketStart) {
    Instant bucketEnd = bucketStart.plusSeconds(query.bucket().equals("hour") ? 3600 : 60);
    Instant bucketFrom = bucketStart.isBefore(query.from()) ? query.from() : bucketStart;
    Instant bucketTo = bucketEnd.isAfter(query.to()) ? query.to() : bucketEnd;
    long trackedNanos =
        trackedDurationNanos(trackingIntervals(query, labelId), bucketFrom, bucketTo);
    boolean isClipped = !bucketFrom.equals(bucketStart) || !bucketTo.equals(bucketEnd);
    Long count =
        trackedNanos == 0
            ? null
            : dataset.posts().stream()
                .filter(post -> matches(post, query, labelId, bucketFrom, bucketTo))
                .count();
    String status =
        trackedNanos == 0
            ? "not_tracked"
            : isClipped || trackedNanos < Duration.between(bucketFrom, bucketTo).toNanos()
                ? "partial"
                : "complete";
    return new Bucket(bucketFrom, bucketTo, count, status, isClipped);
  }

  private long trackedDurationNanos(
      List<Interval> intervals, Instant bucketFrom, Instant bucketTo) {
    long trackedNanos = 0;
    for (Interval interval : intervals) {
      Instant overlapFrom = interval.from().isAfter(bucketFrom) ? interval.from() : bucketFrom;
      Instant overlapTo = interval.to().isBefore(bucketTo) ? interval.to() : bucketTo;
      if (overlapFrom.isBefore(overlapTo))
        trackedNanos += Duration.between(overlapFrom, overlapTo).toNanos();
    }
    return trackedNanos;
  }

  public List<Rank> top(Br1Query query, int limit) {
    validateWindow(query);
    return labels(query.kind()).stream()
        .map(label -> buildSeries(query, label.id()))
        .filter(series -> series.total() != null)
        .map(series -> new Rank(series.label_id(), series.name(), series.total(), series.status()))
        .sorted(Comparator.comparing(Rank::count).reversed().thenComparing(Rank::label_id))
        .limit(limit)
        .toList();
  }

  public Evidence evidence(Br1Query query, String id, int offset, int limit) {
    validateWindow(query);
    requireLabel(query.kind(), id);
    var posts =
        dataset.posts().stream()
            .filter(post -> matches(post, query, id, query.from(), query.to()))
            .sorted(
                Comparator.comparing(Post::event_time).reversed().thenComparing(Post::record_uri))
            .toList();
    var items =
        posts.stream()
            .skip(offset)
            .limit(limit)
            .map(
                post ->
                    new EvidencePost(
                        post.record_uri(),
                        post.author_did(),
                        post.event_time(),
                        post.text(),
                        post.lang(),
                        List.copyOf(storedLabels(post, query.kind()))))
            .toList();
    return new Evidence(items, offset, limit, posts.size(), offset + items.size() < posts.size());
  }
}
