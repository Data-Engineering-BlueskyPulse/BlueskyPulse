package vn.blueskypulse.backend.modules.watchlist.dto;

import java.time.Instant;
import java.util.List;
import vn.blueskypulse.backend.modules.analytics.dto.AnalyticsWindow;

public final class WatchlistAnalyticsDtos {
  private WatchlistAnalyticsDtos() {}

  public record Watchlist(String id, String name) {}

  public record Descriptor(boolean available, String fixture_id, Instant from, Instant to) {}

  public record Capabilities(boolean watchlists, boolean evidence) {}

  public record Bounds(Instant from, Instant to) {}

  public record Source(
      boolean available,
      String reason,
      Capabilities capabilities,
      AnalyticsWindow defaults,
      Bounds fixture_bounds) {}

  public record Bucket(Instant from, Instant to, Long count, String status, boolean clipped) {}

  public record Series(Watchlist watchlist, Long total, String status, List<Bucket> buckets) {}

  public record EvidencePost(
      String record_uri,
      String author_did,
      Instant event_time,
      String text,
      String lang,
      List<String> matched_keywords) {}

  public record Evidence(
      List<EvidencePost> items, long total, int offset, int limit, boolean has_more) {}
}
