package vn.blueskypulse.backend.modules.br1.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.*;
import java.util.*;
import org.springframework.core.io.ClassPathResource;
import vn.blueskypulse.backend.common.exception.ApiException;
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

  private final Dataset data;

  public FixtureBr1DataSource(ObjectMapper mapper) {
    try (var stream = new ClassPathResource("fixtures/br1-demo-v1.json").getInputStream()) {
      data = mapper.readValue(stream, Dataset.class);
      validate();
    } catch (java.io.IOException e) {
      throw new IllegalStateException("Invalid BR1 fixture", e);
    }
  }

  private void validate() {
    if (!data.from().isBefore(data.to())
        || data.posts().stream().map(Post::record_uri).distinct().count() != data.posts().size())
      throw new IllegalStateException("Invalid fixture bounds/URIs");
    for (var kind : List.of("topic", "hashtag")) {
      var ids = labels(kind).stream().map(Label::id).toList();
      if (new HashSet<>(ids).size() != ids.size())
        throw new IllegalStateException("Duplicate fixture label");
      for (var p : data.posts())
        if (!ids.containsAll(stored(p, kind))
            || new HashSet<>(stored(p, kind)).size() != stored(p, kind).size())
          throw new IllegalStateException("Invalid stored fixture labels");
    }
    data.tracking()
        .forEach(
            (id, intervals) -> {
              if (data.hashtags().stream().noneMatch(l -> l.id().equals(id)))
                throw new IllegalStateException("Unknown tracked label");
              Instant last = null;
              for (var i : intervals) {
                if (!i.from().isBefore(i.to()) || (last != null && i.from().isBefore(last)))
                  throw new IllegalStateException("Invalid tracking intervals");
                last = i.to();
              }
            });
  }

  public Descriptor describe() {
    return new Descriptor(true, data.id(), data.from(), data.to());
  }

  public List<Label> labels(String kind) {
    return List.copyOf(kind.equals("topic") ? data.topics() : data.hashtags());
  }

  private Label label(String kind, String id) {
    return labels(kind).stream()
        .filter(l -> l.id().equals(id))
        .findFirst()
        .orElseThrow(() -> new ApiException(404, "LABEL_NOT_FOUND", "Label not found."));
  }

  private void window(Br1Query q) {
    if (q.from().isBefore(data.from()) || q.to().isAfter(data.to()))
      throw new ApiException(
          400, "FIXTURE_WINDOW_OUT_OF_RANGE", "The time window is outside the demo data range.");
  }

  private List<String> stored(Post p, String kind) {
    return kind.equals("topic") ? p.topic_ids() : p.hashtags();
  }

  private List<Interval> intervals(Br1Query q, String id) {
    return q.kind().equals("topic")
        ? List.of(new Interval(data.from(), data.to()))
        : data.tracking().getOrDefault(id, List.of());
  }

  private boolean matches(Post p, Br1Query q, String id, Instant from, Instant to) {
    return !p.event_time().isBefore(from)
        && p.event_time().isBefore(to)
        && stored(p, q.kind()).contains(id)
        && intervals(q, id).stream()
            .anyMatch(i -> !p.event_time().isBefore(i.from()) && p.event_time().isBefore(i.to()));
  }

  public List<Series> series(Br1Query q, List<String> ids) {
    window(q);
    return ids.stream().map(id -> buildSeries(q, id)).toList();
  }

  private Series buildSeries(Br1Query query, String labelId) {
    String name = label(query.kind(), labelId).name();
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
    long trackedNanos = trackedDurationNanos(intervals(query, labelId), bucketFrom, bucketTo);
    boolean isClipped = !bucketFrom.equals(bucketStart) || !bucketTo.equals(bucketEnd);
    Long count =
        trackedNanos == 0
            ? null
            : data.posts().stream()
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

  public List<Rank> top(Br1Query q, int n) {
    window(q);
    return labels(q.kind()).stream()
        .map(l -> buildSeries(q, l.id()))
        .filter(s -> s.total() != null)
        .map(s -> new Rank(s.label_id(), s.name(), s.total(), s.status()))
        .sorted(Comparator.comparing(Rank::count).reversed().thenComparing(Rank::label_id))
        .limit(n)
        .toList();
  }

  public Evidence evidence(Br1Query q, String id, int offset, int limit) {
    window(q);
    label(q.kind(), id);
    var posts =
        data.posts().stream()
            .filter(p -> matches(p, q, id, q.from(), q.to()))
            .sorted(
                Comparator.comparing(Post::event_time).reversed().thenComparing(Post::record_uri))
            .toList();
    var items =
        posts.stream()
            .skip(offset)
            .limit(limit)
            .map(
                p ->
                    new EvidencePost(
                        p.record_uri(),
                        p.author_did(),
                        p.event_time(),
                        p.text(),
                        p.lang(),
                        List.copyOf(stored(p, q.kind()))))
            .toList();
    return new Evidence(items, offset, limit, posts.size(), offset + items.size() < posts.size());
  }
}
