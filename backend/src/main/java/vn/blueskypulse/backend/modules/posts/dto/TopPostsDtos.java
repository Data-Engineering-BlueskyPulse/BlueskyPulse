package vn.blueskypulse.backend.modules.posts.dto;

import java.math.BigInteger;
import java.time.Instant;
import java.util.List;
import vn.blueskypulse.backend.common.exception.ApiException;

public final class TopPostsDtos {
  private TopPostsDtos() {}

  public record Label(String id, String name) {}

  public record Catalogue(List<Label> topics, List<Label> hashtags) {}

  public record Descriptor(boolean available, String fixture_id, Instant from, Instant to) {}

  public record Bounds(Instant from, Instant to) {}

  public record Capabilities(boolean top_posts, boolean evidence) {}

  public record Defaults(
      String scope,
      String label,
      Instant from,
      Instant to,
      String timezone,
      int top_n,
      Weights weights) {}

  public record Source(
      boolean available,
      String reason,
      Capabilities capabilities,
      Defaults defaults,
      Bounds fixture_bounds) {}

  public record Scope(String kind, String label) {}

  public record Preview(
      String author_did,
      String display_name,
      String handle,
      String text,
      Instant post_created_at) {}

  public record Counts(long likes, long reposts, long replies, long quotes) {
    public Counts add(String type) {
      return switch (type) {
        case "like" -> new Counts(Math.incrementExact(likes), reposts, replies, quotes);
        case "repost" -> new Counts(likes, Math.incrementExact(reposts), replies, quotes);
        case "reply" -> new Counts(likes, reposts, Math.incrementExact(replies), quotes);
        case "quote" -> new Counts(likes, reposts, replies, Math.incrementExact(quotes));
        default -> throw new IllegalStateException("Invalid interaction type");
      };
    }
  }

  public record Contributions(long like, long repost, long reply, long quote) {
    public long total() {
      return safe(
          BigInteger.valueOf(like)
              .add(BigInteger.valueOf(repost))
              .add(BigInteger.valueOf(reply))
              .add(BigInteger.valueOf(quote)));
    }
  }

  public record Weights(int like, int repost, int reply, int quote) {
    public Contributions contributions(Counts counts) {
      return new Contributions(
          product(counts.likes(), like),
          product(counts.reposts(), repost),
          product(counts.replies(), reply),
          product(counts.quotes(), quote));
    }

    private static long product(long count, int weight) {
      safe(BigInteger.valueOf(count));
      return safe(BigInteger.valueOf(count).multiply(BigInteger.valueOf(weight)));
    }
  }

  private static long safe(BigInteger value) {
    if (value.signum() < 0 || value.compareTo(BigInteger.valueOf(9007199254740991L)) > 0)
      throw new ApiException(
          503, "NUMERIC_RANGE_UNSUPPORTED", "The result exceeds the supported numeric range.");
    return value.longValueExact();
  }

  public record RankedPost(
      String subject_uri,
      long likes,
      long reposts,
      long replies,
      long quotes,
      long score,
      String preview_status,
      Preview preview) {
    public Counts counts() {
      return new Counts(likes, reposts, replies, quotes);
    }

    public RankedPost restricted() {
      return new RankedPost(
          subject_uri, likes, reposts, replies, quotes, score, "restricted", null);
    }
  }

  public record Ranking(Scope scope, Weights weights, int top_n, List<RankedPost> items) {}

  public record Detail(
      Scope scope, Weights weights, RankedPost item, Contributions contributions) {}
}
