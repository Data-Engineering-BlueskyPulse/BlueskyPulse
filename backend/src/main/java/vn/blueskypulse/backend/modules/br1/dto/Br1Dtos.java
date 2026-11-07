package vn.blueskypulse.backend.modules.br1.dto;

import java.time.Instant;
import java.util.List;

public final class Br1Dtos {
  private Br1Dtos() {}

  public record Label(String id, String name) {}

  public record Interval(Instant from, Instant to) {}

  public record Bucket(Instant from, Instant to, Long count, String status, boolean clipped) {}

  public record Series(
      String label_id, String name, Long total, String status, List<Bucket> buckets) {}

  public record Rank(String label_id, String name, Long count, String status) {}

  public record Post(
      String record_uri,
      String author_did,
      Instant event_time,
      String text,
      String lang,
      List<String> topic_ids,
      List<String> hashtags) {}

  public record EvidencePost(
      String record_uri,
      String author_did,
      Instant event_time,
      String text,
      String lang,
      List<String> label_ids) {}

  public record Evidence(
      List<EvidencePost> items, int offset, int limit, int total, boolean has_more) {}

  public record Descriptor(boolean available, String fixture_id, Instant from, Instant to) {}
}
