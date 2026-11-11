package vn.blueskypulse.backend.modules.catalogue.repository;

import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import vn.blueskypulse.backend.modules.catalogue.dto.CatalogueDtos.*;

/**
 * Reads and edits the rows of the pipeline's catalogue tables in the {@code public} schema.
 * Processing owns their definition (backend/db/*.sql); the app never creates or alters the tables.
 * Rows are disabled, never deleted, because stored analytics keep referring to their ids.
 */
@Repository
public class CatalogueRepository {
  private final JdbcClient jdbc;

  public CatalogueRepository(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  public List<Topic> topics() {
    return jdbc.sql(
            "SELECT topic_id, name, keywords, hashtags, enabled, updated_at"
                + " FROM public.topic_dictionary ORDER BY lower(name), topic_id")
        .query(
            (rs, row) ->
                new Topic(
                    rs.getString("topic_id"),
                    rs.getString("name"),
                    strings(rs, "keywords"),
                    strings(rs, "hashtags"),
                    rs.getBoolean("enabled"),
                    instant(rs, "updated_at")))
        .list();
  }

  public List<Watchlist> watchlists() {
    return jdbc.sql(
            "SELECT watchlist_id, name, keywords, enabled, updated_at"
                + " FROM public.watchlist_dictionary ORDER BY lower(name), watchlist_id")
        .query(
            (rs, row) ->
                new Watchlist(
                    rs.getString("watchlist_id"),
                    rs.getString("name"),
                    strings(rs, "keywords"),
                    rs.getBoolean("enabled"),
                    instant(rs, "updated_at")))
        .list();
  }

  public List<TrackedHashtag> hashtags() {
    return jdbc.sql("SELECT hashtag, enabled FROM public.tracked_hashtags ORDER BY hashtag")
        .query((rs, row) -> new TrackedHashtag(rs.getString("hashtag"), rs.getBoolean("enabled")))
        .list();
  }

  public Optional<Topic> topic(String id) {
    return topics().stream().filter(topic -> topic.id().equals(id)).findFirst();
  }

  public Optional<Watchlist> watchlist(String id) {
    return watchlists().stream().filter(watchlist -> watchlist.id().equals(id)).findFirst();
  }

  public Optional<TrackedHashtag> hashtag(String hashtag) {
    return hashtags().stream().filter(tracked -> tracked.hashtag().equals(hashtag)).findFirst();
  }

  /** Fails with a duplicate-key error when the id is taken. */
  public void insertTopic(String id, String name, List<String> keywords, List<String> hashtags) {
    jdbc.sql(
            "INSERT INTO public.topic_dictionary(topic_id, name, keywords, hashtags, enabled,"
                + " updated_at) VALUES(?, ?, ?, ?, true, CURRENT_TIMESTAMP)")
        .params(id, name, keywords.toArray(String[]::new), hashtags.toArray(String[]::new))
        .update();
  }

  /** Returns false when the topic is missing or was changed after {@code expectedUpdatedAt}. */
  public boolean updateTopic(
      String id, String name, List<String> keywords, List<String> hashtags, Instant expected) {
    return jdbc.sql(
                "UPDATE public.topic_dictionary SET name=?, keywords=?, hashtags=?,"
                    + " updated_at=CURRENT_TIMESTAMP WHERE topic_id=? AND updated_at=?")
            .params(
                name,
                keywords.toArray(String[]::new),
                hashtags.toArray(String[]::new),
                id,
                expected.atOffset(ZoneOffset.UTC))
            .update()
        == 1;
  }

  public boolean setTopicEnabled(String id, boolean enabled) {
    return jdbc.sql(
                "UPDATE public.topic_dictionary SET enabled=?, updated_at=CURRENT_TIMESTAMP"
                    + " WHERE topic_id=?")
            .params(enabled, id)
            .update()
        == 1;
  }

  public void insertWatchlist(String id, String name, List<String> keywords) {
    jdbc.sql(
            "INSERT INTO public.watchlist_dictionary(watchlist_id, name, keywords, enabled,"
                + " updated_at) VALUES(?, ?, ?, true, CURRENT_TIMESTAMP)")
        .params(id, name, keywords.toArray(String[]::new))
        .update();
  }

  public boolean updateWatchlist(String id, String name, List<String> keywords, Instant expected) {
    return jdbc.sql(
                "UPDATE public.watchlist_dictionary SET name=?, keywords=?,"
                    + " updated_at=CURRENT_TIMESTAMP WHERE watchlist_id=? AND updated_at=?")
            .params(name, keywords.toArray(String[]::new), id, expected.atOffset(ZoneOffset.UTC))
            .update()
        == 1;
  }

  public boolean setWatchlistEnabled(String id, boolean enabled) {
    return jdbc.sql(
                "UPDATE public.watchlist_dictionary SET enabled=?, updated_at=CURRENT_TIMESTAMP"
                    + " WHERE watchlist_id=?")
            .params(enabled, id)
            .update()
        == 1;
  }

  public void insertHashtag(String hashtag) {
    jdbc.sql("INSERT INTO public.tracked_hashtags(hashtag, enabled) VALUES(?, true)")
        .params(hashtag)
        .update();
  }

  public boolean setHashtagEnabled(String hashtag, boolean enabled) {
    return jdbc.sql("UPDATE public.tracked_hashtags SET enabled=? WHERE hashtag=?")
            .params(enabled, hashtag)
            .update()
        == 1;
  }

  /** Who changed which shared catalogue item, kept in the app schema. */
  public void recordChange(
      UUID workspace, UUID actor, String kind, String itemId, String action, String after) {
    jdbc.sql(
            "INSERT INTO app.catalogue_change(id, workspace_id, actor_id, kind, item_id, action,"
                + " after_value) VALUES(:id, :workspace, :actor, :kind, :item, :action, :after)")
        .param("id", UUID.randomUUID())
        .param("workspace", workspace)
        .param("actor", actor)
        .param("kind", kind)
        .param("item", itemId)
        .param("action", action)
        .param("after", after)
        .update();
  }

  private static List<String> strings(ResultSet rs, String column) throws SQLException {
    Array array = rs.getArray(column);
    if (array == null) return List.of();
    return Arrays.stream((Object[]) array.getArray()).map(String::valueOf).toList();
  }

  private static Instant instant(ResultSet rs, String column) throws SQLException {
    return rs.getObject(column, OffsetDateTime.class).toInstant();
  }
}
