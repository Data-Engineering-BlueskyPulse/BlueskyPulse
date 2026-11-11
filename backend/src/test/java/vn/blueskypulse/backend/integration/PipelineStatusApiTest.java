package vn.blueskypulse.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import javax.sql.DataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class PipelineStatusApiTest extends CollaborationTestSupport {
  @Autowired DataSource dataSource;

  /** The pipeline owns these tables; tests create them the way it would, then start empty. */
  @BeforeEach
  void createPipelineTables() throws Exception {
    String vendor;
    try (var connection = dataSource.getConnection()) {
      vendor = connection.getMetaData().getDatabaseProductName().equals("H2") ? "h2" : "postgresql";
    }
    new ResourceDatabasePopulator(new ClassPathResource("pipeline-schema/" + vendor + ".sql"))
        .execute(dataSource);
    for (String table : new String[] {"job", "pipeline_heartbeat"})
      jdbc.sql("DELETE FROM public." + table).update();
  }

  private static JsonNode component(JsonNode body, String id) {
    for (JsonNode component : body.get("components"))
      if (component.get("id").asText().equals(id)) return component;
    throw new AssertionError("No component " + id + " in " + body);
  }

  @Test
  void needsASession() throws Exception {
    assertThat(new Browser().call("GET", "/pipeline/status", null, false).statusCode())
        .isEqualTo(401);
  }

  @Test
  void anAdminSeesEveryStageAndItsRecords() throws Exception {
    jdbc.sql(
            "INSERT INTO public.job(id, job_type, status, desired_state, lease_expires_at)"
                + " VALUES(1, 'realtime', 'running', 'running', ?)")
        .param(java.sql.Timestamp.from(java.time.Instant.now().plusSeconds(60)))
        .update();
    jdbc.sql(
            "INSERT INTO public.pipeline_heartbeat(component, run_id, state, started_at,"
                + " heartbeat_at, last_batch_id, last_batch_at, dropped_since_start)"
                + " VALUES('processing-source', 'run', 'running', CURRENT_TIMESTAMP,"
                + " CURRENT_TIMESTAMP, 12, CURRENT_TIMESTAMP, 0)")
        .update();
    jdbc.sql(
            "INSERT INTO public.pipeline_heartbeat(component, run_id, state, started_at,"
                + " heartbeat_at, last_error, last_error_at, dropped_since_start)"
                + " VALUES('processing-sink', 'run', 'failed', CURRENT_TIMESTAMP,"
                + " CURRENT_TIMESTAMP, 'ClickHouse code 252', CURRENT_TIMESTAMP, 4)")
        .update();
    var admin = admin();

    var response = admin.call("GET", "/pipeline/status", null, false);

    assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
    assertThat(response.headers().firstValue("Cache-Control")).hasValue("no-store");
    var body = admin.json(response);
    assertThat(component(body, "collector").get("status").asText()).isEqualTo("healthy");
    var source = component(body, "processing-source");
    assertThat(source.get("status").asText()).isEqualTo("healthy");
    assertThat(source.at("/details/last_batch_id").asLong()).isEqualTo(12);
    var sink = component(body, "processing-sink");
    assertThat(sink.get("status").asText()).isEqualTo("stopped");
    assertThat(sink.get("reason").asText()).isEqualTo("FAILED");
    assertThat(sink.at("/details/last_error").asText()).isEqualTo("ClickHouse code 252");
    assertThat(component(body, "data").get("reason").asText()).isEqualTo("SOURCE_NOT_CONNECTED");
    assertThat(body.get("overall").asText()).isEqualTo("stopped");
  }

  @Test
  void aRealtimeJobWhoseLeaseExpiredIsStopped() throws Exception {
    jdbc.sql(
            "INSERT INTO public.job(id, job_type, status, desired_state, lease_expires_at)"
                + " VALUES(2, 'realtime', 'running', 'running', ?)")
        .param(java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(120)))
        .update();
    var admin = admin();

    var body = admin.json(admin.call("GET", "/pipeline/status", null, false));

    assertThat(component(body, "collector").get("reason").asText()).isEqualTo("WORKER_STOPPED");
  }

  @Test
  void emptyPipelineTablesReadAsUnknownNotAsAnError() throws Exception {
    var admin = admin();

    var body = admin.json(admin.call("GET", "/pipeline/status", null, false));

    assertThat(component(body, "collector").get("reason").asText()).isEqualTo("NO_REALTIME_JOB");
    assertThat(component(body, "processing-source").get("reason").asText())
        .isEqualTo("NO_HEARTBEAT");
    assertThat(body.get("overall").asText()).isEqualTo("unknown");
  }

  @Test
  void aMemberWithoutAnalyticsReadIsRefused() throws Exception {
    var admin = admin();
    var workspace = java.util.UUID.fromString(me(admin).at("/workspace/id").asText());
    makeUser(membershipOfWorkspace(workspace));
    deny(membershipOfWorkspace(workspace), "analytics.read");

    assertThat(admin.call("GET", "/pipeline/status", null, false).statusCode()).isEqualTo(403);
  }
}
