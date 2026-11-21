package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class CollectorJobApiTest extends CollaborationTestSupport {
  @Autowired javax.sql.DataSource dataSource;

  @BeforeEach
  void resetJobs() throws Exception {
    PipelineTables.createCollectorJob(dataSource);
    jdbc.sql("DELETE FROM public.task").update();
    jdbc.sql("DELETE FROM public.job").update();
  }

  @Test
  void adminCreatesAndControlsRealtimeJob() throws Exception {
    var admin = admin();
    var created =
        admin.call(
            "POST",
            "/collector/jobs/realtime",
            mapper.readTree(
                """
                {
                  "name": "ui-realtime",
                  "collections": ["app.bsky.feed.post", "app.bsky.feed.like"],
                  "operations": ["create"],
                  "kinds": ["commit"]
                }
                """),
            true);
    assertThat(created.statusCode()).as(created.body()).isEqualTo(201);
    long id = admin.json(created).get("id").asLong();
    var listed = admin.json(admin.call("GET", "/collector/jobs", null, false));
    assertThat(listed.get("jobs")).hasSize(1);
    assertThat(listed.get("jobs").get(0).get("name").asText()).isEqualTo("ui-realtime");

    assertThat(admin.call("POST", "/collector/jobs/" + id + "/pause", null, true).statusCode())
        .isEqualTo(204);
    var paused = admin.json(admin.call("GET", "/collector/jobs/" + id, null, false)).get("job");
    assertThat(paused.get("desired_state").asText()).isEqualTo("paused");

    assertThat(admin.call("POST", "/collector/jobs/" + id + "/resume", null, true).statusCode())
        .isEqualTo(204);
    var resumed = admin.json(admin.call("GET", "/collector/jobs/" + id, null, false)).get("job");
    assertThat(resumed.get("desired_state").asText()).isEqualTo("running");
  }

  @Test
  void creatingAJobRequiresWorkspaceUpdate() throws Exception {
    var admin = admin();
    var workspace = java.util.UUID.fromString(me(admin).at("/workspace/id").asText());
    makeUser(membershipOfWorkspace(workspace));

    var response =
        admin.call(
            "POST",
            "/collector/jobs/realtime",
            mapper.readTree("{\"name\":\"x\",\"kinds\":[\"commit\"]}"),
            true);
    assertThat(response.statusCode()).as(response.body()).isEqualTo(403);
    assertThat(admin.json(response).get("code").asText()).isEqualTo("FORBIDDEN");
  }

  @Test
  void invalidParamsAreRejected() throws Exception {
    var admin = admin();
    var response =
        admin.call(
            "POST",
            "/collector/jobs/realtime",
            mapper.readTree(
                """
                {"name":"bad","kinds":["sync"],"operations":["create"]}
                """),
            true);
    assertThat(response.statusCode()).as(response.body()).isEqualTo(400);
    assertThat(admin.json(response).get("code").asText()).isEqualTo("INVALID_JOB_PARAMS");
  }
}
