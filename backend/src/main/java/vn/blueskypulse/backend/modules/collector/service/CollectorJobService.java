package vn.blueskypulse.backend.modules.collector.service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.collector.CollectorJobParamsValidator;
import vn.blueskypulse.backend.modules.collector.CollectorSettings;
import vn.blueskypulse.backend.modules.collector.dto.CollectorJobDtos.*;
import vn.blueskypulse.backend.modules.collector.repository.CollectorJobRepository;
import vn.blueskypulse.backend.modules.permission.service.Permission;
import vn.blueskypulse.backend.modules.permission.service.WorkspaceAccess;

@Service
public class CollectorJobService {
  private final WorkspaceAccess access;
  private final CollectorJobRepository repository;
  private final CollectorJobParamsValidator validator;
  private final CollectorSettings defaults;

  public CollectorJobService(
      WorkspaceAccess access,
      CollectorJobRepository repository,
      CollectorJobParamsValidator validator,
      CollectorSettings defaults) {
    this.access = access;
    this.repository = repository;
    this.validator = validator;
    this.defaults = defaults;
  }

  public JobsResponse list(UUID user) {
    access.require(user, Permission.ANALYTICS_READ);
    ensureTables();
    return new JobsResponse(repository.listJobs());
  }

  public JobDetail get(UUID user, long jobId) {
    access.require(user, Permission.ANALYTICS_READ);
    ensureTables();
    return repository
        .findJob(jobId)
        .orElseThrow(
            () -> new ApiException(404, "JOB_NOT_FOUND", "No collection job with that id."));
  }

  public CreatedJob createRealtime(UUID user, CreateRealtimeRequest body) {
    access.require(user, Permission.WORKSPACE_UPDATE);
    ensureTables();
    if (body.name() == null || body.name().isBlank()) {
      throw fieldError("name", "Name is required.");
    }
    Map<String, Object> params = new LinkedHashMap<>();
    params.put("host", valueOrDefault(body.host(), defaults.jetstreamHost()));
    params.put("topic", valueOrDefault(body.topic(), defaults.kafkaTopicLive()));
    params.put(
        "kinds",
        nonEmpty(body.kinds(), List.of("commit", "sync")));
    params.put("zstd", body.zstd() != null && body.zstd());
    if (body.cursor() != null) params.put("cursor", body.cursor());
    putIfNonEmpty(params, "collections", body.collections());
    putIfNonEmpty(params, "dids", body.dids());
    putIfNonEmpty(params, "operations", body.operations());
    validate(params);
    long id = insert("realtime", body.name().trim(), params);
    return new CreatedJob(id, "realtime");
  }

  public CreatedJob createBackfill(UUID user, CreateBackfillRequest body) {
    access.require(user, Permission.WORKSPACE_UPDATE);
    ensureTables();
    if (body.name() == null || body.name().isBlank()) {
      throw fieldError("name", "Name is required.");
    }
    Map<String, Object> params = new LinkedHashMap<>();
    params.put("host", valueOrDefault(body.host(), defaults.jetstreamHost()));
    params.put("topic", valueOrDefault(body.topic(), defaults.kafkaTopicBackfill()));
    params.put(
        "kinds",
        nonEmpty(body.kinds(), List.of("commit", "sync")));
    if (body.after_seq() != null) params.put("after_seq", body.after_seq());
    if (body.before_seq() != null) params.put("before_seq", body.before_seq());
    putIfNonEmpty(params, "collections", body.collections());
    putIfNonEmpty(params, "dids", body.dids());
    putIfNonEmpty(params, "operations", body.operations());
    putIfNonEmpty(params, "segments", body.segments());
    validate(params);
    long id = insert("backfill", body.name().trim(), params);
    return new CreatedJob(id, "backfill");
  }

  public void pause(UUID user, long jobId) {
    mutate(user, jobId, "paused");
  }

  public void resume(UUID user, long jobId) {
    mutate(user, jobId, "running");
  }

  public void cancel(UUID user, long jobId) {
    mutate(user, jobId, "cancelled");
  }

  public void retry(UUID user, long jobId) {
    access.require(user, Permission.WORKSPACE_UPDATE);
    ensureTables();
    requireJob(jobId);
    repository.retryJob(jobId);
  }

  private void mutate(UUID user, long jobId, String desired) {
    access.require(user, Permission.WORKSPACE_UPDATE);
    ensureTables();
    requireJob(jobId);
    repository.setDesiredState(jobId, desired);
  }

  private void requireJob(long jobId) {
    if (!repository.jobExists(jobId)) {
      throw new ApiException(404, "JOB_NOT_FOUND", "No collection job with that id.");
    }
  }

  private void ensureTables() {
    if (!repository.tablesExist()) {
      throw new ApiException(
          503,
          "COLLECTOR_NOT_INITIALISED",
          "Collector tables are missing. Run bluesky-collector db migrate.");
    }
  }

  private void validate(Map<String, Object> params) {
    try {
      validator.validate(params);
    } catch (IllegalArgumentException bad) {
      throw new ApiException(400, "INVALID_JOB_PARAMS", bad.getMessage());
    }
  }

  private long insert(String jobType, String name, Map<String, Object> params) {
    return repository.createJob(name, jobType, params);
  }

  private static void putIfNonEmpty(Map<String, Object> params, String key, List<String> values) {
    if (values != null && !values.isEmpty()) params.put(key, new ArrayList<>(values));
  }

  private static List<String> nonEmpty(List<String> values, List<String> fallback) {
    return values != null && !values.isEmpty() ? values : fallback;
  }

  private static String valueOrDefault(String value, String fallback) {
    return value == null || value.isBlank() ? fallback : value.trim();
  }

  private static ApiException fieldError(String field, String message) {
    return new ApiException(400, "INVALID_REQUEST", message, Map.of(field, message));
  }
}
