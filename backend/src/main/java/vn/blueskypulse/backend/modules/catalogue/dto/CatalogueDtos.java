package vn.blueskypulse.backend.modules.catalogue.dto;

import java.time.Instant;
import java.util.List;

/** The shared topic, watchlist and tracked-hashtag catalogue that the pipeline reads per batch. */
public final class CatalogueDtos {
  private CatalogueDtos() {}

  public record Topic(
      String id,
      String name,
      List<String> keywords,
      List<String> hashtags,
      boolean enabled,
      Instant updated_at) {}

  public record Watchlist(
      String id, String name, List<String> keywords, boolean enabled, Instant updated_at) {}

  public record TrackedHashtag(String hashtag, boolean enabled) {}

  public record Items<T>(List<T> items) {}

  /** {@code updated_at} is the value last read; a stale one means someone else edited the item. */
  public record TopicWrite(
      String id, String name, List<String> keywords, List<String> hashtags, Instant updated_at) {}

  public record WatchlistWrite(String id, String name, List<String> keywords, Instant updated_at) {}

  public record HashtagWrite(String hashtag) {}

  public record EnabledWrite(Boolean enabled) {}

  /**
   * The pipeline keeps no record the app can read of which catalogue a batch used, so a save is
   * never reported as applied.
   */
  public record PipelineApplication(String status) {
    public static final PipelineApplication UNCONFIRMED = new PipelineApplication("unconfirmed");
  }

  public record Saved<T>(T item, PipelineApplication pipeline_application) {
    public static <T> Saved<T> of(T item) {
      return new Saved<>(item, PipelineApplication.UNCONFIRMED);
    }
  }
}
