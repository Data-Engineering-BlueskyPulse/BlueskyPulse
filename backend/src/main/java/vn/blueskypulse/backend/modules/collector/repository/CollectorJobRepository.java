package vn.blueskypulse.backend.modules.collector.repository;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.jdbc.BadSqlGrammarException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import vn.blueskypulse.backend.modules.collector.dto.CollectorJobDtos.JobDetail;
import vn.blueskypulse.backend.modules.collector.dto.CollectorJobDtos.JobSummary;
import vn.blueskypulse.backend.modules.collector.dto.CollectorJobDtos.TaskSummary;

@Repository
public class CollectorJobRepository {
  private final JdbcClient jdbc;
  private final ObjectMapper objectMapper;

  public CollectorJobRepository(JdbcClient jdbc, ObjectMapper objectMapper) {
    this.jdbc = jdbc;
    this.objectMapper = objectMapper;
  }

  public boolean tablesExist() {
    try {
      jdbc.sql("SELECT 1 FROM public.job LIMIT 1").query(Integer.class).optional();
      return true;
    } catch (BadSqlGrammarException missing) {
      return false;
    }
  }

  public List<JobSummary> listJobs() {
    return jdbc.sql(
            """
            SELECT id, name, job_type, status, desired_state, cursor_seq, last_error,
                   created_at, updated_at
            FROM public.job
            ORDER BY id DESC
            LIMIT 200
            """)
        .query(this::mapJob)
        .list();
  }

  public Optional<JobDetail> findJob(long jobId) {
    Optional<JobSummary> job =
        jdbc.sql(
                """
                SELECT id, name, job_type, status, desired_state, cursor_seq, last_error,
                       created_at, updated_at
                FROM public.job WHERE id = :id
                """)
            .param("id", jobId)
            .query(this::mapJob)
            .optional();
    if (job.isEmpty()) return Optional.empty();
    List<TaskSummary> tasks = listTasks(jobId);
    return Optional.of(new JobDetail(job.get(), tasks));
  }

  public long createJob(String name, String jobType, Map<String, Object> params) {
    String json;
    try {
      json = objectMapper.writeValueAsString(params);
    } catch (com.fasterxml.jackson.core.JsonProcessingException failure) {
      throw new IllegalStateException(failure);
    }
    return jdbc.sql(
            """
            INSERT INTO public.job (name, job_type, params)
            VALUES (:name, :type, CAST(:params AS jsonb))
            RETURNING id
            """)
        .param("name", name)
        .param("type", jobType)
        .param("params", json)
        .query(Long.class)
        .single();
  }

  public boolean jobExists(long jobId) {
    return jdbc.sql("SELECT 1 FROM public.job WHERE id = :id")
        .param("id", jobId)
        .query(Integer.class)
        .optional()
        .isPresent();
  }

  public void setDesiredState(long jobId, String desired) {
    jdbc.sql("UPDATE public.job SET desired_state = :desired WHERE id = :id")
        .param("desired", desired)
        .param("id", jobId)
        .update();
  }

  public void retryJob(long jobId) {
    jdbc.sql(
            """
            UPDATE public.task
            SET status = 'pending', attempts = 0, last_error = NULL,
                next_attempt_at = NULL, bytes_downloaded = 0,
                last_published_seq = NULL, lease_owner = NULL, lease_expires_at = NULL
            WHERE job_id = :id AND status = 'failed'
            """)
        .param("id", jobId)
        .update();
    jdbc.sql(
            """
            UPDATE public.job
            SET status = 'running', desired_state = 'running',
                last_error = NULL, attempts = 0
            WHERE id = :id
            """)
        .param("id", jobId)
        .update();
  }

  private List<TaskSummary> listTasks(long jobId) {
    try {
      return jdbc.sql(
              """
              SELECT id, segment_name, status, last_error, updated_at
              FROM public.task
              WHERE job_id = :id
              ORDER BY id
              """)
          .param("id", jobId)
          .query(this::mapTask)
          .list();
    } catch (BadSqlGrammarException missing) {
      return List.of();
    }
  }

  private JobSummary mapJob(ResultSet rs, int row) throws SQLException {
    return new JobSummary(
        rs.getLong("id"),
        rs.getString("name"),
        rs.getString("job_type"),
        rs.getString("status"),
        rs.getString("desired_state"),
        number(rs, "cursor_seq"),
        rs.getString("last_error"),
        instant(rs, "created_at"),
        instant(rs, "updated_at"));
  }

  private TaskSummary mapTask(ResultSet rs, int row) throws SQLException {
    return new TaskSummary(
        rs.getLong("id"),
        rs.getString("segment_name"),
        rs.getString("status"),
        rs.getString("last_error"),
        instant(rs, "updated_at"));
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
