package vn.blueskypulse.backend.modules.languages.dto;

import java.time.Instant;
import java.util.List;

public final class LanguageAnalyticsDtos {
  private LanguageAnalyticsDtos() {}

  public record Descriptor(boolean available, String fixture_id, Instant from, Instant to) {}

  public record Bounds(Instant from, Instant to) {}

  public record Defaults(
      String scope, String label, List<String> langs, Instant from, Instant to, String timezone) {}

  public record Capabilities(boolean comparison, boolean series, boolean top_hashtags_all_scope) {}

  public record Source(
      boolean available,
      String reason,
      Capabilities capabilities,
      Defaults defaults,
      Bounds fixture_bounds) {}

  public record Language(String code, String name) {}

  public record Topic(String id, String name) {}

  public record Catalogue(List<Language> languages, List<Topic> topics) {}

  public record Scope(String kind, String label) {}

  public record Row(
      String lang,
      long new_post_count,
      long active_post_count,
      long active_authors,
      long interaction_count,
      long posts_with_response,
      Double avg_interaction_per_active_post,
      Double response_rate,
      String row_status) {}

  public record UnknownShare(
      long unknown_active_post_count, long all_language_active_post_count, Double value) {}

  public record Comparison(
      Scope scope,
      List<Row> rows,
      UnknownShare unknown_share,
      List<Hashtag> top_hashtags,
      String top_hashtags_status) {}

  public record Bucket(
      Instant from,
      Instant to,
      long new_post_count,
      long interaction_count,
      boolean clipped,
      String status) {}

  public record LanguageSeries(String lang, List<Bucket> buckets) {}

  public record Series(Scope scope, List<LanguageSeries> series) {}

  public record Hashtag(String hashtag, long active_post_count) {}

  public record TopHashtags(
      Scope scope, String lang, List<Hashtag> top_hashtags, String top_hashtags_status) {}
}
