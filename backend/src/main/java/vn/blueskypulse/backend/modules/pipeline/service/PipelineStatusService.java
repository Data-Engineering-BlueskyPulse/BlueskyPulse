package vn.blueskypulse.backend.modules.pipeline.service;

import static vn.blueskypulse.backend.modules.pipeline.dto.PipelineStatus.State.*;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;
import vn.blueskypulse.backend.modules.permission.service.Permission;
import vn.blueskypulse.backend.modules.permission.service.WorkspaceAccess;
import vn.blueskypulse.backend.modules.pipeline.dto.PipelineStatus;
import vn.blueskypulse.backend.modules.pipeline.dto.PipelineStatus.Component;
import vn.blueskypulse.backend.modules.pipeline.dto.PipelineStatus.State;
import vn.blueskypulse.backend.modules.pipeline.repository.PipelineStatusRepository;
import vn.blueskypulse.backend.modules.pipeline.repository.PipelineStatusRepository.RealtimeJob;
import vn.blueskypulse.backend.modules.pipeline.repository.PipelineStatusRepository.StreamHeartbeat;

/**
 * Turns the pipeline's own records into one state per stage. Computed on each request, so the app
 * needs no scheduler; every stage reports why it is not healthy.
 */
@Service
public class PipelineStatusService {
  /** A store that is not connected says nothing about the pipeline itself. */
  private static final String NOT_CONNECTED = "SOURCE_NOT_CONNECTED";

  private static final int MAX_ERROR_CHARS = 300;
  private static final Pattern URL = Pattern.compile("\\w+://\\S+");

  /** One stage's identity and evidence, so each rule only states the verdict. */
  private record Stage(String id, Instant seen, Map<String, Object> details) {
    Component is(State status, String reason, String message) {
      return new Component(id, status, seen, reason, message, details);
    }
  }

  private final WorkspaceAccess access;
  private final PipelineStatusRepository repository;
  private final DataFreshness freshness;
  private final PipelineThresholds limits;
  private final Clock clock;

  public PipelineStatusService(
      WorkspaceAccess access,
      PipelineStatusRepository repository,
      DataFreshness freshness,
      PipelineThresholds limits,
      Clock clock) {
    this.access = access;
    this.repository = repository;
    this.freshness = freshness;
    this.limits = limits;
    this.clock = clock;
  }

  public PipelineStatus get(UUID user) {
    access.require(user, Permission.ANALYTICS_READ);
    Instant now = clock.instant();
    Component collector = collector(now);
    var heartbeats = repository.heartbeats();
    var reading = freshness.current();
    var components = new ArrayList<Component>();
    components.add(collector);
    components.add(stream("processing-source", heartbeats, collector, now));
    components.add(stream("processing-sink", heartbeats, collector, now));
    components.add(data(reading, now));
    return new PipelineStatus(overall(components), now, reading.through(), components);
  }

  private Component collector(Instant now) {
    var lookup = repository.realtimeJob();
    if (!lookup.tablesExist())
      return unknown("collector", "NOT_INITIALISED", "Collector tables are missing.");
    if (lookup.job().isEmpty())
      return unknown("collector", "NO_REALTIME_JOB", "No realtime collection job exists.");
    RealtimeJob job = lookup.job().get();
    Map<String, Object> details = new LinkedHashMap<>();
    details.put("job_id", job.id());
    details.put("job_status", job.status());
    if (job.lastError() != null) details.put("last_error", brief(job.lastError()));
    var stage = new Stage("collector", job.updatedAt(), details);
    if ("failed".equals(job.status()))
      return stage.is(STOPPED, "JOB_FAILED", "The realtime collection job failed.");
    if ("paused".equals(job.status()) || "paused".equals(job.desiredState()))
      return stage.is(PAUSED, "PAUSED", "The realtime collection job is paused.");
    // Only the job's own lease proves a worker runs it: another worker, such as a backfill one,
    // keeps reporting while the realtime job is orphaned.
    if (job.leaseExpiresAt() == null)
      return stage.is(STOPPED, "WORKER_STOPPED", "No collector worker has taken the realtime job.");
    if (!job.leaseExpiresAt().isAfter(now))
      return stage.is(
          STOPPED,
          "WORKER_STOPPED",
          "The realtime job lost its worker " + inWords(age(job.leaseExpiresAt(), now)) + " ago.");
    return stage.is(HEALTHY, null, "Collecting.");
  }

  private Component stream(
      String id, Optional<List<StreamHeartbeat>> heartbeats, Component collector, Instant now) {
    if (heartbeats.isEmpty())
      return unknown(id, "NOT_INITIALISED", "Run init-postgres to create the heartbeat table.");
    var row = heartbeats.get().stream().filter(beat -> beat.component().equals(id)).findFirst();
    if (row.isEmpty()) return unknown(id, "NO_HEARTBEAT", "This stream has never reported.");
    StreamHeartbeat beat = row.get();
    Map<String, Object> details = new LinkedHashMap<>();
    details.put("run_id", beat.runId());
    details.put("last_batch_id", beat.lastBatchId());
    details.put("last_batch_at", beat.lastBatchAt());
    details.put("last_batch_rows", beat.lastBatchRows());
    details.put("dropped_since_start", beat.dropped());
    if (beat.lastError() != null && streamErrorRelevant(beat)) {
      details.put("last_error", brief(beat.lastError()));
      details.put("last_error_at", beat.lastErrorAt());
    }
    Instant seen = beat.heartbeatAt();
    var stage = new Stage(id, seen, details);
    if ("failed".equals(beat.state()))
      return stage.is(STOPPED, "FAILED", "The stream stopped with an error.");
    if ("stopped".equals(beat.state()))
      return stage.is(STOPPED, "STOPPED", "The stream was stopped.");
    if (age(seen, now).compareTo(limits.streamStale()) > 0)
      return stage.is(
          STOPPED, "HEARTBEAT_LOST", "No heartbeat for " + inWords(age(seen, now)) + ".");
    if (beat.dropped() > 0)
      return stage.is(
          DELAYED,
          "DROPPING_DATA",
          beat.dropped() + " records were dropped since this stream started.");
    Instant lastWork = beat.lastBatchAt() != null ? beat.lastBatchAt() : beat.startedAt();
    if (collector.status() == HEALTHY && age(lastWork, now).compareTo(limits.batchIdle()) > 0)
      return stage.is(
          DELAYED,
          "NO_RECENT_BATCH",
          "No batch for " + inWords(age(lastWork, now)) + " while the collector is running.");
    return stage.is(HEALTHY, null, "Processing.");
  }

  private Component data(DataFreshness.Reading reading, Instant now) {
    return switch (reading.availability()) {
      case NOT_CONNECTED -> unknown("data", NOT_CONNECTED, "ClickHouse is not connected.");
      case UNAVAILABLE -> unknown("data", "SOURCE_UNAVAILABLE", "ClickHouse cannot be reached.");
      case EMPTY -> unknown("data", "NO_DATA", "No data has been stored yet.");
      case KNOWN -> {
        var stage = new Stage("data", reading.through(), Map.of());
        Duration old = age(reading.through(), now);
        yield old.compareTo(limits.dataStale()) > 0
            ? stage.is(DELAYED, "DATA_STALE", "The newest stored data is " + inWords(old) + " old.")
            : stage.is(HEALTHY, null, "Data is current.");
      }
    };
  }

  private static Component unknown(String id, String reason, String message) {
    return new Stage(id, null, Map.of()).is(UNKNOWN, reason, message);
  }

  /** The worst state; a stage that is not connected does not count against the pipeline. */
  private static State overall(List<Component> components) {
    return components.stream()
        .filter(component -> !NOT_CONNECTED.equals(component.reason()))
        .map(Component::status)
        .max(Comparator.naturalOrder())
        .orElse(UNKNOWN);
  }

  private static Duration age(Instant then, Instant now) {
    Duration age = Duration.between(then, now);
    return age.isNegative() ? Duration.ZERO : age;
  }

  private static String inWords(Duration age) {
    return age.toSeconds() < 120 ? age.toSeconds() + " seconds" : age.toMinutes() + " minutes";
  }

  /** First line only, without URLs, so a stored error never leaks hosts or credentials. */
  /** Omit errors from a previous run while the stream is running again. */
  private static boolean streamErrorRelevant(StreamHeartbeat beat) {
    if ("failed".equals(beat.state()) || "stopped".equals(beat.state())) {
      return true;
    }
    if (beat.lastError() == null || beat.lastErrorAt() == null || beat.startedAt() == null) {
      return false;
    }
    return !beat.lastErrorAt().isBefore(beat.startedAt());
  }

  private static String brief(String error) {
    String line = URL.matcher(error.strip().lines().findFirst().orElse("")).replaceAll("<url>");
    return line.length() <= MAX_ERROR_CHARS ? line : line.substring(0, MAX_ERROR_CHARS);
  }
}
