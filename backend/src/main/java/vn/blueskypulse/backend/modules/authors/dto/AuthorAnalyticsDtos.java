package vn.blueskypulse.backend.modules.authors.dto;

import java.time.Instant;
import java.util.List;

public final class AuthorAnalyticsDtos {
  private AuthorAnalyticsDtos() {}

  public record Descriptor(boolean available, String fixture_id, Instant from, Instant to) {}

  public record Bounds(Instant from, Instant to) {}

  public record Defaults(
      String topic_id, Instant from, Instant to, String timezone, String metric, int top_n) {}

  public record Capabilities(boolean ranking, boolean series) {}

  public record Source(
      boolean available,
      String reason,
      Capabilities capabilities,
      Defaults defaults,
      Bounds fixture_bounds) {}

  public record Topic(String id, String name) {}

  public record Catalogue(List<Topic> topics) {}

  public record Row(
      String author_did, long new_post_count, long interaction_count, long distinct_engagers) {}

  public record Ranking(String topic_id, String metric, int top_n, List<Row> items) {}

  public record Totals(long new_post_count, long interaction_count, long distinct_engagers) {}

  public record Bucket(
      Instant from,
      Instant to,
      long new_post_count,
      long interaction_count,
      boolean clipped,
      String status) {}

  public record Series(String topic_id, String author_did, Totals totals, List<Bucket> buckets) {}
}
