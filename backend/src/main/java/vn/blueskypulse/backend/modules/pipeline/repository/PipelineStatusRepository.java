package vn.blueskypulse.backend.modules.pipeline.repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.BadSqlGrammarException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/**
 * Read-only view of the tables the pipeline keeps in schema {@code public}: the collector's {@code
 * job}, and processing's {@code pipeline_heartbeat}. The app never creates them; a missing table
 * reads as "not initialised".
 */
@Repository
public class PipelineStatusRepository {
  public record StreamHeartbeat(
      String component,
      String runId,
      String state,
      Instant startedAt,
      Instant heartbeatAt,
      Long lastBatchId,
      Instant lastBatchAt,
      Long lastBatchRows,
      String lastError,
      Instant lastErrorAt,
      long dropped) {}

  /**
   * {@code leaseExpiresAt} is renewed by the worker that runs the job; it is the liveness proof.
   */
  public record RealtimeJob(
      long id,
      String status,
      String desiredState,
      Instant leaseExpiresAt,
      String lastError,
      Instant updatedAt) {}

  /** The job that matters, or none; {@code tablesExist} is false when the collector never ran. */
  public record JobLookup(boolean tablesExist, Optional<RealtimeJob> job) {}

  private final JdbcClient jdbc;

  public PipelineStatusRepository(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  /** Empty when processing has not created its heartbeat table. */
  public Optional<List<StreamHeartbeat>> heartbeats() {
    try {
      return Optional.of(
          jdbc.sql(
                  "SELECT component, run_id, state, started_at, heartbeat_at, last_batch_id,"
                      + " last_batch_at, last_batch_rows, last_error, last_error_at,"
                      + " dropped_since_start FROM public.pipeline_heartbeat")
              .query(
                  (rs, row) ->
                      new StreamHeartbeat(
                          rs.getString("component"),
                          rs.getString("run_id"),
                          rs.getString("state"),
                          instant(rs, "started_at"),
                          instant(rs, "heartbeat_at"),
                          number(rs, "last_batch_id"),
                          instant(rs, "last_batch_at"),
                          number(rs, "last_batch_rows"),
                          rs.getString("last_error"),
                          instant(rs, "last_error_at"),
                          rs.getLong("dropped_since_start")))
              .list());
    } catch (BadSqlGrammarException missingTable) {
      return Optional.empty();
    }
  }

  /** The realtime job that matters now: a running one first, otherwise the latest open one. */
  public JobLookup realtimeJob() {
    try {
      return new JobLookup(
          true,
          jdbc.sql(
                  "SELECT id, status, desired_state, lease_expires_at, last_error, updated_at"
                      + " FROM public.job WHERE job_type = 'realtime'"
                      + " AND status NOT IN ('completed', 'cancelled')"
                      + " AND desired_state <> 'cancelled'"
                      + " ORDER BY CASE WHEN status = 'running' THEN 0 ELSE 1 END, updated_at DESC"
                      + " LIMIT 1")
              .query(
                  (rs, row) ->
                      new RealtimeJob(
                          rs.getLong("id"),
                          rs.getString("status"),
                          rs.getString("desired_state"),
                          instant(rs, "lease_expires_at"),
                          rs.getString("last_error"),
                          instant(rs, "updated_at")))
              .optional());
    } catch (BadSqlGrammarException missingTable) {
      return new JobLookup(false, Optional.empty());
    }
  }

  private static Instant instant(ResultSet rs, String column) throws SQLException {
    OffsetDateTime value = rs.getObject(column, OffsetDateTime.class);
    return value == null ? null : value.toInstant();
  }

  private static Long number(ResultSet rs, String column) throws SQLException {
    long value = rs.getLong(column);
    return rs.wasNull() ? null : value;
  }
}
