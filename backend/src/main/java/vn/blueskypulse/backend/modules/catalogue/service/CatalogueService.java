package vn.blueskypulse.backend.modules.catalogue.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.BadSqlGrammarException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.catalogue.dto.CatalogueDtos.*;
import vn.blueskypulse.backend.modules.catalogue.repository.CatalogueRepository;
import vn.blueskypulse.backend.modules.member.service.WorkspaceLock;
import vn.blueskypulse.backend.modules.permission.service.Permission;
import vn.blueskypulse.backend.modules.permission.service.WorkspaceAccess;

/**
 * The shared catalogue the pipeline reads for each new batch. Every workspace sees and edits the
 * same rows; an edit affects new posts only and is never reported as applied.
 */
@Service
public class CatalogueService {
  private final WorkspaceAccess access;
  private final WorkspaceLock lock;
  private final CatalogueRepository catalogue;
  private final TransactionTemplate transaction;
  private final ObjectMapper mapper;

  public CatalogueService(
      WorkspaceAccess access,
      WorkspaceLock lock,
      CatalogueRepository catalogue,
      TransactionTemplate transaction,
      ObjectMapper mapper) {
    this.access = access;
    this.lock = lock;
    this.catalogue = catalogue;
    this.transaction = transaction;
    this.mapper = mapper;
  }

  public Items<Topic> topics(UUID actor) {
    access.require(actor, Permission.TOPICS_READ);
    return new Items<>(read(catalogue::topics));
  }

  public Items<Watchlist> watchlists(UUID actor) {
    access.require(actor, Permission.WATCHLISTS_READ);
    return new Items<>(read(catalogue::watchlists));
  }

  public Items<TrackedHashtag> hashtags(UUID actor) {
    access.require(actor, Permission.HASHTAGS_READ);
    return new Items<>(read(catalogue::hashtags));
  }

  public Saved<Topic> createTopic(UUID actor, TopicWrite write) {
    String id = CatalogueRules.id("id", write.id());
    String name = CatalogueRules.name("name", write.name());
    List<String> keywords = CatalogueRules.keywords("keywords", write.keywords());
    List<String> hashtags = CatalogueRules.hashtags("hashtags", write.hashtags());
    requireARule(keywords.size() + hashtags.size());
    return change(
        actor,
        Permission.TOPICS_MANAGE,
        "topic",
        id,
        "create",
        () -> {
          insert(() -> catalogue.insertTopic(id, name, keywords, hashtags));
          return catalogue.topic(id);
        });
  }

  public Saved<Topic> updateTopic(UUID actor, String topicId, TopicWrite write) {
    String id = existingId(topicId);
    String name = CatalogueRules.name("name", write.name());
    List<String> keywords = CatalogueRules.keywords("keywords", write.keywords());
    List<String> hashtags = CatalogueRules.hashtags("hashtags", write.hashtags());
    requireARule(keywords.size() + hashtags.size());
    requireVersion(write.updated_at());
    return change(
        actor,
        Permission.TOPICS_MANAGE,
        "topic",
        id,
        "update",
        () -> {
          if (!catalogue.updateTopic(id, name, keywords, hashtags, write.updated_at()))
            throw missingOrStale(catalogue.topic(id).isPresent());
          return catalogue.topic(id);
        });
  }

  public Saved<Topic> setTopicEnabled(UUID actor, String topicId, EnabledWrite write) {
    String id = existingId(topicId);
    boolean enabled = requireEnabled(write);
    return change(
        actor,
        Permission.TOPICS_MANAGE,
        "topic",
        id,
        enabled ? "enable" : "disable",
        () -> catalogue.setTopicEnabled(id, enabled) ? catalogue.topic(id) : Optional.empty());
  }

  public Saved<Watchlist> createWatchlist(UUID actor, WatchlistWrite write) {
    String id = CatalogueRules.id("id", write.id());
    String name = CatalogueRules.name("name", write.name());
    List<String> keywords = CatalogueRules.keywords("keywords", write.keywords());
    requireARule(keywords.size());
    return change(
        actor,
        Permission.WATCHLISTS_MANAGE,
        "watchlist",
        id,
        "create",
        () -> {
          insert(() -> catalogue.insertWatchlist(id, name, keywords));
          return catalogue.watchlist(id);
        });
  }

  public Saved<Watchlist> updateWatchlist(UUID actor, String watchlistId, WatchlistWrite write) {
    String id = existingId(watchlistId);
    String name = CatalogueRules.name("name", write.name());
    List<String> keywords = CatalogueRules.keywords("keywords", write.keywords());
    requireARule(keywords.size());
    requireVersion(write.updated_at());
    return change(
        actor,
        Permission.WATCHLISTS_MANAGE,
        "watchlist",
        id,
        "update",
        () -> {
          if (!catalogue.updateWatchlist(id, name, keywords, write.updated_at()))
            throw missingOrStale(catalogue.watchlist(id).isPresent());
          return catalogue.watchlist(id);
        });
  }

  public Saved<Watchlist> setWatchlistEnabled(UUID actor, String watchlistId, EnabledWrite write) {
    String id = existingId(watchlistId);
    boolean enabled = requireEnabled(write);
    return change(
        actor,
        Permission.WATCHLISTS_MANAGE,
        "watchlist",
        id,
        enabled ? "enable" : "disable",
        () ->
            catalogue.setWatchlistEnabled(id, enabled)
                ? catalogue.watchlist(id)
                : Optional.empty());
  }

  public Saved<TrackedHashtag> trackHashtag(UUID actor, HashtagWrite write) {
    String hashtag = CatalogueRules.hashtag("hashtag", write.hashtag());
    return change(
        actor,
        Permission.HASHTAGS_MANAGE,
        "hashtag",
        hashtag,
        "create",
        () -> {
          insert(() -> catalogue.insertHashtag(hashtag));
          return catalogue.hashtag(hashtag);
        });
  }

  public Saved<TrackedHashtag> setHashtagEnabled(UUID actor, String hashtag, EnabledWrite write) {
    boolean enabled = requireEnabled(write);
    return change(
        actor,
        Permission.HASHTAGS_MANAGE,
        "hashtag",
        hashtag,
        enabled ? "enable" : "disable",
        () ->
            catalogue.setHashtagEnabled(hashtag, enabled)
                ? catalogue.hashtag(hashtag)
                : Optional.empty());
  }

  /**
   * Checks the permission again under the workspace lock, applies the edit and records who made it,
   * all in one transaction. An empty result means the item does not exist.
   */
  private <T> Saved<T> change(
      UUID actor,
      Permission permission,
      String kind,
      String itemId,
      String action,
      Supplier<Optional<T>> edit) {
    return transaction.execute(
        status -> {
          UUID workspace = lock.lockWorkspaceOf(actor, permission);
          T saved = read(edit).orElseThrow(CatalogueService::notFound);
          catalogue.recordChange(workspace, actor, kind, itemId, action, json(saved));
          return Saved.of(saved);
        });
  }

  /** A table processing has not created yet is reported as such, not as an outage. */
  private static <T> T read(Supplier<T> query) {
    try {
      return query.get();
    } catch (BadSqlGrammarException missingTable) {
      throw new ApiException(
          409,
          "CATALOGUE_NOT_INITIALISED",
          "This catalogue has not been set up by the processing service yet.");
    }
  }

  private static void insert(Runnable insert) {
    try {
      insert.run();
    } catch (DuplicateKeyException taken) {
      throw new ApiException(409, "CATALOGUE_EXISTS", "An item with this ID already exists.");
    }
  }

  /** A path id that could never be stored is the same as a missing item. */
  private static String existingId(String id) {
    try {
      return CatalogueRules.id("id", id);
    } catch (ApiException malformed) {
      throw notFound();
    }
  }

  private static void requireARule(int ruleCount) {
    if (ruleCount == 0)
      throw new ApiException(
          400,
          "VALIDATION_ERROR",
          "Please check your information.",
          java.util.Map.of("keywords", "Add at least one keyword or hashtag."));
  }

  private static void requireVersion(java.time.Instant updatedAt) {
    if (updatedAt == null)
      throw new ApiException(
          400,
          "VALIDATION_ERROR",
          "Please check your information.",
          java.util.Map.of("updated_at", "Send the updated_at value you last read."));
  }

  private static boolean requireEnabled(EnabledWrite write) {
    if (write.enabled() == null)
      throw new ApiException(
          400,
          "VALIDATION_ERROR",
          "Please check your information.",
          java.util.Map.of("enabled", "Send true or false."));
    return write.enabled();
  }

  private static ApiException missingOrStale(boolean exists) {
    return exists
        ? new ApiException(
            409,
            "CATALOGUE_CONFLICT",
            "Someone else changed this item. Reload it and apply your changes again.")
        : notFound();
  }

  private static ApiException notFound() {
    return new ApiException(404, "CATALOGUE_NOT_FOUND", "Catalogue item not found.");
  }

  private String json(Object saved) {
    try {
      return mapper.writeValueAsString(saved);
    } catch (JsonProcessingException impossible) {
      throw new IllegalStateException(impossible);
    }
  }
}
