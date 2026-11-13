package vn.blueskypulse.backend.modules.collector.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.List;
import java.util.Map;

public final class CollectorJobDtos {
  private CollectorJobDtos() {}

  public record JobSummary(
      long id,
      String name,
      String job_type,
      String status,
      String desired_state,
      Long cursor_seq,
      String last_error,
      Instant created_at,
      Instant updated_at) {}

  public record JobDetail(JobSummary job, List<TaskSummary> tasks) {}

  public record TaskSummary(
      long id,
      String segment_name,
      String status,
      String last_error,
      Instant updated_at) {}

  public record JobsResponse(List<JobSummary> jobs) {}

  public record CreateRealtimeRequest(
      String name,
      Long cursor,
      List<String> collections,
      List<String> dids,
      List<String> kinds,
      List<String> operations,
      Boolean zstd,
      String host,
      String topic) {}

  public record CreateBackfillRequest(
      String name,
      Long after_seq,
      Long before_seq,
      List<String> collections,
      List<String> dids,
      List<String> kinds,
      List<String> operations,
      List<String> segments,
      String host,
      String topic) {}

  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record CreatedJob(long id, String job_type) {}
}
