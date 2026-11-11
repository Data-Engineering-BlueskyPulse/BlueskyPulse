package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class CatalogueApiTest extends CollaborationTestSupport {
  @Autowired DataSource dataSource;

  /** The pipeline owns these tables; tests create them the way processing would. */
  @BeforeEach
  void createPipelineTables() throws Exception {
    String vendor;
    try (var connection = dataSource.getConnection()) {
      vendor = connection.getMetaData().getDatabaseProductName().equals("H2") ? "h2" : "postgresql";
    }
    new ResourceDatabasePopulator(new ClassPathResource("catalogue-schema/" + vendor + ".sql"))
        .execute(dataSource);
  }

  private static String id(String prefix) {
    return prefix + "-" + UUID.randomUUID().toString().substring(0, 8);
  }

  private static JsonNode item(JsonNode body, String field, String value) {
    for (JsonNode item : body.get("items")) if (item.get(field).asText().equals(value)) return item;
    throw new AssertionError("No item with " + field + "=" + value + " in " + body);
  }

  @Test
  void listsTopicsWithTheirRulesIncludingDisabledOnes() throws Exception {
    String enabled = id("topic");
    String disabled = id("topic");
    jdbc.sql(
            "INSERT INTO public.topic_dictionary(topic_id,name,keywords,hashtags,enabled)"
                + " VALUES(?,?,?,?,?)")
        .params(
            enabled, "Tech", new String[] {"machine learning", "ai"}, new String[] {"tech"}, true)
        .update();
    jdbc.sql(
            "INSERT INTO public.topic_dictionary(topic_id,name,keywords,enabled)"
                + " VALUES(?,?,?,?)")
        .params(disabled, "Old topic", new String[] {"legacy"}, false)
        .update();
    var user = join(admin(), "USER");

    var response = user.browser().call("GET", "/catalogue/topics", null, false);

    assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
    var body = user.browser().json(response);
    var topic = item(body, "id", enabled);
    assertThat(topic.get("name").asText()).isEqualTo("Tech");
    assertThat(topic.get("keywords"))
        .extracting(JsonNode::asText)
        .containsExactly("machine learning", "ai");
    assertThat(topic.get("hashtags")).extracting(JsonNode::asText).containsExactly("tech");
    assertThat(topic.get("enabled").asBoolean()).isTrue();
    assertThat(topic.get("updated_at").asText()).isNotBlank();
    var old = item(body, "id", disabled);
    assertThat(old.get("enabled").asBoolean()).isFalse();
    assertThat(old.get("hashtags")).isEmpty();
  }

  @Test
  void listsWatchlistsAndTrackedHashtags() throws Exception {
    String watchlist = id("watch");
    String hashtag = id("tag");
    jdbc.sql(
            "INSERT INTO public.watchlist_dictionary(watchlist_id,name,keywords,enabled)"
                + " VALUES(?,?,?,?)")
        .params(watchlist, "Brand", new String[] {"bluesky pulse"}, true)
        .update();
    jdbc.sql("INSERT INTO public.tracked_hashtags(hashtag,enabled) VALUES(?,?)")
        .params(hashtag, false)
        .update();
    var admin = admin();

    var watchlists = admin.json(admin.call("GET", "/catalogue/watchlists", null, false));
    var hashtags = admin.json(admin.call("GET", "/catalogue/hashtags", null, false));

    assertThat(item(watchlists, "id", watchlist).get("keywords"))
        .extracting(JsonNode::asText)
        .containsExactly("bluesky pulse");
    assertThat(item(hashtags, "hashtag", hashtag).get("enabled").asBoolean()).isFalse();
  }

  @Test
  void eachListNeedsItsOwnReadPermission() throws Exception {
    var admin = admin();
    var workspace = UUID.fromString(me(admin).at("/workspace/id").asText());
    makeUser(membershipOfWorkspace(workspace));
    deny(membershipOfWorkspace(workspace), "topics.read");

    assertThat(admin.call("GET", "/catalogue/topics", null, false).statusCode()).isEqualTo(403);
    assertThat(admin.call("GET", "/catalogue/watchlists", null, false).statusCode()).isEqualTo(200);
    assertThat(admin.call("GET", "/catalogue/hashtags", null, false).statusCode()).isEqualTo(200);
  }

  private static Map<String, Object> topicBody(String id, String name, Object updatedAt) {
    var body = new HashMap<String, Object>();
    if (id != null) body.put("id", id);
    body.put("name", name);
    body.put("keywords", List.of("Machine   Learning", "AI", "ai"));
    body.put("hashtags", List.of("#DeepLearning"));
    if (updatedAt != null) body.put("updated_at", updatedAt);
    return body;
  }

  @Test
  void anAdminCreatesEditsAndDisablesATopicWithNormalisedRules() throws Exception {
    var admin = admin();
    String id = id("topic").replace('-', '_');

    var created =
        admin.call("POST", "/catalogue/topics", topicBody(id, "  Machine learning ", null), true);

    assertThat(created.statusCode()).as(created.body()).isEqualTo(201);
    var topic = admin.json(created).get("item");
    assertThat(topic.get("name").asText()).isEqualTo("Machine learning");
    assertThat(topic.get("keywords"))
        .extracting(JsonNode::asText)
        .containsExactly("ai", "machine learning");
    assertThat(topic.get("hashtags")).extracting(JsonNode::asText).containsExactly("deeplearning");
    assertThat(topic.get("enabled").asBoolean()).isTrue();
    // The pipeline publishes nothing the app could read to confirm a batch used the change.
    assertThat(admin.json(created).at("/pipeline_application/status").asText())
        .isEqualTo("unconfirmed");

    var edited =
        admin.call(
            "PUT",
            "/catalogue/topics/" + id,
            topicBody(null, "ML", topic.get("updated_at").asText()),
            true);
    assertThat(edited.statusCode()).as(edited.body()).isEqualTo(200);
    assertThat(admin.json(edited).at("/item/name").asText()).isEqualTo("ML");

    var stale =
        admin.call(
            "PUT",
            "/catalogue/topics/" + id,
            topicBody(null, "Late edit", topic.get("updated_at").asText()),
            true);
    assertThat(stale.statusCode()).isEqualTo(409);
    assertThat(admin.json(stale).get("code").asText()).isEqualTo("CATALOGUE_CONFLICT");

    var disabled =
        admin.call("PUT", "/catalogue/topics/" + id + "/enabled", Map.of("enabled", false), true);
    assertThat(disabled.statusCode()).as(disabled.body()).isEqualTo(200);
    assertThat(admin.json(disabled).at("/item/enabled").asBoolean()).isFalse();
    assertThat(admin.json(disabled).at("/item/name").asText()).isEqualTo("ML");

    assertThat(
            jdbc.sql(
                    "SELECT action FROM app.catalogue_change WHERE kind='topic' AND item_id=:id"
                        + " ORDER BY created_at, action")
                .param("id", id)
                .query(String.class)
                .list())
        .containsExactlyInAnyOrder("create", "update", "disable");
  }

  @Test
  void topicWritesRejectBadInputDuplicatesAndUnknownItems() throws Exception {
    var admin = admin();
    String id = id("topic").replace('-', '_');
    assertThat(
            admin
                .call("POST", "/catalogue/topics", topicBody(id, "First", null), true)
                .statusCode())
        .isEqualTo(201);

    var duplicate = admin.call("POST", "/catalogue/topics", topicBody(id, "Again", null), true);
    assertThat(duplicate.statusCode()).isEqualTo(409);
    assertThat(admin.json(duplicate).get("code").asText()).isEqualTo("CATALOGUE_EXISTS");

    var badId = admin.call("POST", "/catalogue/topics", topicBody("Not Valid", "X", null), true);
    assertThat(badId.statusCode()).isEqualTo(400);
    assertThat(admin.json(badId).at("/field_errors/id").asText()).isNotBlank();

    var noRules =
        admin.call(
            "POST",
            "/catalogue/topics",
            Map.of("id", id + "x", "name", "Empty", "keywords", List.of(), "hashtags", List.of()),
            true);
    assertThat(noRules.statusCode()).isEqualTo(400);
    assertThat(admin.json(noRules).at("/field_errors/keywords").asText()).isNotBlank();

    var badHashtag =
        admin.call(
            "POST",
            "/catalogue/topics",
            Map.of(
                "id",
                id + "y",
                "name",
                "Bad",
                "keywords",
                List.of("ok"),
                "hashtags",
                List.of("two words")),
            true);
    assertThat(badHashtag.statusCode()).isEqualTo(400);
    assertThat(admin.json(badHashtag).at("/field_errors/hashtags").asText()).isNotBlank();

    var unknown =
        admin.call("PUT", "/catalogue/topics/never_created/enabled", Map.of("enabled", true), true);
    assertThat(unknown.statusCode()).isEqualTo(404);
    assertThat(admin.json(unknown).get("code").asText()).isEqualTo("CATALOGUE_NOT_FOUND");
    assertThat(
            admin
                .call("PUT", "/catalogue/topics/Not%20Valid/enabled", Map.of("enabled", true), true)
                .statusCode())
        .isEqualTo(404);
  }

  @Test
  void anAdminManagesWatchlistsAndTrackedHashtags() throws Exception {
    var admin = admin();
    String watchlist = id("wl");
    String hashtag = id("tag");

    var created =
        admin.call(
            "POST",
            "/catalogue/watchlists",
            Map.of("id", watchlist, "name", "Brand", "keywords", List.of("Bluesky  Pulse")),
            true);
    assertThat(created.statusCode()).as(created.body()).isEqualTo(201);
    assertThat(admin.json(created).at("/item/keywords/0").asText()).isEqualTo("bluesky pulse");
    var edited =
        admin.call(
            "PUT",
            "/catalogue/watchlists/" + watchlist,
            Map.of(
                "name", "Brand watch",
                "keywords", List.of("pulse"),
                "updated_at", admin.json(created).at("/item/updated_at").asText()),
            true);
    assertThat(edited.statusCode()).as(edited.body()).isEqualTo(200);
    assertThat(admin.json(edited).at("/item/name").asText()).isEqualTo("Brand watch");
    assertThat(
            admin
                .call(
                    "PUT",
                    "/catalogue/watchlists/" + watchlist,
                    Map.of(
                        "name",
                        "No rules",
                        "keywords",
                        List.of(),
                        "updated_at",
                        "2026-01-01T00:00:00Z"),
                    true)
                .statusCode())
        .isEqualTo(400);
    assertThat(
            admin
                .json(
                    admin.call(
                        "PUT",
                        "/catalogue/watchlists/" + watchlist + "/enabled",
                        Map.of("enabled", false),
                        true))
                .at("/item/enabled")
                .asBoolean())
        .isFalse();

    var tracked =
        admin.call(
            "POST", "/catalogue/hashtags", Map.of("hashtag", "#" + hashtag.toUpperCase()), true);
    assertThat(tracked.statusCode()).as(tracked.body()).isEqualTo(201);
    assertThat(admin.json(tracked).at("/item/hashtag").asText()).isEqualTo(hashtag);
    assertThat(admin.json(tracked).at("/item/enabled").asBoolean()).isTrue();
    assertThat(
            admin
                .call("POST", "/catalogue/hashtags", Map.of("hashtag", hashtag), true)
                .statusCode())
        .isEqualTo(409);
    var untracked =
        admin.call(
            "PUT", "/catalogue/hashtags/" + hashtag + "/enabled", Map.of("enabled", false), true);
    assertThat(untracked.statusCode()).as(untracked.body()).isEqualTo(200);
    assertThat(admin.json(untracked).at("/item/enabled").asBoolean()).isFalse();
    assertThat(
            admin
                .call(
                    "PUT",
                    "/catalogue/hashtags/never-tracked/enabled",
                    Map.of("enabled", true),
                    true)
                .statusCode())
        .isEqualTo(404);
    assertThat(
            admin
                .call("PUT", "/catalogue/hashtags/" + hashtag + "/enabled", Map.of(), true)
                .statusCode())
        .isEqualTo(400);
  }

  @Test
  void writingNeedsTheMatchingManagePermission() throws Exception {
    var admin = admin();
    var user = join(admin, "USER");
    var body = Map.of("hashtag", id("tag"));

    assertThat(user.browser().call("POST", "/catalogue/hashtags", body, true).statusCode())
        .isEqualTo(403);
    assertThat(
            user.browser()
                .call(
                    "POST",
                    "/catalogue/topics",
                    topicBody(id("t").replace('-', '_'), "T", null),
                    true)
                .statusCode())
        .isEqualTo(403);

    var manager =
        joinRole(
            admin,
            createRole(
                    admin,
                    "Hashtag manager",
                    List.of("hashtags.read", "hashtags.manage"),
                    List.of())
                .get("id")
                .asText());
    assertThat(manager.browser().call("POST", "/catalogue/hashtags", body, true).statusCode())
        .isEqualTo(201);
    assertThat(
            manager
                .browser()
                .call(
                    "POST",
                    "/catalogue/watchlists",
                    Map.of("id", id("wl"), "name", "W", "keywords", List.of("k")),
                    true)
                .statusCode())
        .isEqualTo(403);
    assertThat(new Browser().call("POST", "/catalogue/hashtags", body, false).statusCode())
        .isIn(401, 403);
  }

  @Test
  void anonymousAndWorkspacelessCallersAreRejected() throws Exception {
    assertThat(new Browser().call("GET", "/catalogue/topics", null, false).statusCode())
        .isEqualTo(401);
    var outsider = signedInWithoutWorkspace();
    assertThat(outsider.browser().call("GET", "/catalogue/hashtags", null, false).statusCode())
        .isEqualTo(404);
  }
}
