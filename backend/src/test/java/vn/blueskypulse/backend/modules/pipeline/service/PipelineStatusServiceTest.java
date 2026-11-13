package vn.blueskypulse.backend.modules.pipeline.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import vn.blueskypulse.backend.modules.permission.service.WorkspaceAccess;
import vn.blueskypulse.backend.modules.pipeline.dto.PipelineStatus;
import vn.blueskypulse.backend.modules.pipeline.dto.PipelineStatus.Component;
import vn.blueskypulse.backend.modules.pipeline.dto.PipelineStatus.State;
import vn.blueskypulse.backend.modules.pipeline.repository.PipelineStatusRepository;
import vn.blueskypulse.backend.modules.pipeline.repository.PipelineStatusRepository.JobLookup;
import vn.blueskypulse.backend.modules.pipeline.repository.PipelineStatusRepository.RealtimeJob;
import vn.blueskypulse.backend.modules.pipeline.repository.PipelineStatusRepository.StreamHeartbeat;
import vn.blueskypulse.backend.modules.pipeline.service.DataFreshness.Availability;
import vn.blueskypulse.backend.modules.pipeline.service.DataFreshness.Reading;

class PipelineStatusServiceTest {
  static final Instant NOW = Instant.parse("2026-11-11T12:00:00Z");

  PipelineStatusRepository repository = mock(PipelineStatusRepository.class);
  DataFreshness freshness = mock(DataFreshness.class);
  PipelineStatusService service;

  @BeforeEach
  void setUp() {
    service =
        new PipelineStatusService(
            mock(WorkspaceAccess.class),
            repository,
            freshness,
            new PipelineThresholds(
                Duration.ofSeconds(90), Duration.ofMinutes(5), Duration.ofMinutes(10)),
            Clock.fixed(NOW, ZoneOffset.UTC));
    healthy();
  }

  /** Everything healthy; tests then break one thing. */
  void healthy() {
    when(repository.realtimeJob())
        .thenReturn(new JobLookup(true, Optional.of(job("running", "running"))));
    when(repository.heartbeats())
        .thenReturn(
            Optional.of(
                List.of(
                    beat(
                        "processing-source",
                        "running",
                        NOW.minusSeconds(10),
                        0,
                        NOW.minusSeconds(20)),
                    beat(
                        "processing-sink",
                        "running",
                        NOW.minusSeconds(10),
                        0,
                        NOW.minusSeconds(20)))));
    when(freshness.current())
        .thenReturn(new Reading(Availability.KNOWN, NOW.minus(Duration.ofMinutes(1))));
  }

  /** A job whose lease is renewed: it expires a minute from now. */
  static RealtimeJob job(String status, String desired) {
    return jobWithLease(status, desired, NOW.plusSeconds(60));
  }

  static RealtimeJob jobWithLease(String status, String desired, Instant lease) {
    return new RealtimeJob(7, status, desired, lease, null, NOW.minusSeconds(10));
  }

  static StreamHeartbeat beat(
      String component, String state, Instant heartbeat, long dropped, Instant lastBatch) {
    return new StreamHeartbeat(
        component,
        "run",
        state,
        NOW.minusSeconds(3600),
        heartbeat,
        5L,
        lastBatch,
        10L,
        null,
        null,
        dropped);
  }

  PipelineStatus status() {
    return service.get(UUID.randomUUID());
  }

  static Component component(PipelineStatus status, String id) {
    return status.components().stream().filter(c -> c.id().equals(id)).findFirst().orElseThrow();
  }

  @Test
  void everythingHealthyReportsHealthyWithDataThrough() {
    var status = status();

    assertThat(status.overall()).isEqualTo(State.HEALTHY);
    assertThat(status.components())
        .extracting(Component::id)
        .containsExactly("collector", "processing-source", "processing-sink", "data");
    assertThat(status.data_through()).isEqualTo(NOW.minus(Duration.ofMinutes(1)));
  }

  @Test
  void aFailedJobStopsTheCollectorAndShowsAShortenedError() {
    when(repository.realtimeJob())
        .thenReturn(
            new JobLookup(
                true,
                Optional.of(
                    new RealtimeJob(
                        7,
                        "failed",
                        "running",
                        null,
                        "boom at http://user:pw@kafka:9092\nstack line",
                        NOW))));

    var collector = component(status(), "collector");

    assertThat(collector.status()).isEqualTo(State.STOPPED);
    assertThat(collector.reason()).isEqualTo("JOB_FAILED");
    assertThat(collector.details().get("last_error")).isEqualTo("boom at <url>");
    assertThat(status().overall()).isEqualTo(State.STOPPED);
  }

  @Test
  void aPausedJobIsPausedAndOnlyOutranksHealthy() {
    when(repository.realtimeJob())
        .thenReturn(new JobLookup(true, Optional.of(job("paused", "paused"))));

    assertThat(component(status(), "collector").status()).isEqualTo(State.PAUSED);
    assertThat(status().overall()).isEqualTo(State.PAUSED);
  }

  @Test
  void anExpiredOrMissingLeaseStopsTheCollectorWhateverOtherWorkersDo() {
    when(repository.realtimeJob())
        .thenReturn(
            new JobLookup(
                true, Optional.of(jobWithLease("running", "running", NOW.minusSeconds(5)))));

    var expired = component(status(), "collector");

    assertThat(expired.status()).isEqualTo(State.STOPPED);
    assertThat(expired.reason()).isEqualTo("WORKER_STOPPED");
    when(repository.realtimeJob())
        .thenReturn(new JobLookup(true, Optional.of(jobWithLease("pending", "running", null))));
    assertThat(component(status(), "collector").status()).isEqualTo(State.STOPPED);
  }

  @Test
  void missingCollectorTablesAndMissingJobAreUnknown() {
    when(repository.realtimeJob()).thenReturn(new JobLookup(false, Optional.empty()));
    assertThat(component(status(), "collector").reason()).isEqualTo("NOT_INITIALISED");
    when(repository.realtimeJob()).thenReturn(new JobLookup(true, Optional.empty()));
    assertThat(component(status(), "collector").reason()).isEqualTo("NO_REALTIME_JOB");
    assertThat(status().overall()).isEqualTo(State.UNKNOWN);
  }

  @Test
  void aFailedOrStaleStreamIsStopped() {
    when(repository.heartbeats())
        .thenReturn(
            Optional.of(
                List.of(
                    beat("processing-source", "failed", NOW.minusSeconds(5), 0, NOW),
                    beat("processing-sink", "running", NOW.minusSeconds(91), 0, NOW))));

    var status = status();

    assertThat(component(status, "processing-source").reason()).isEqualTo("FAILED");
    assertThat(component(status, "processing-sink").reason()).isEqualTo("HEARTBEAT_LOST");
    assertThat(status.overall()).isEqualTo(State.STOPPED);
  }

  @Test
  void droppedRecordsDelayAStream() {
    when(repository.heartbeats())
        .thenReturn(
            Optional.of(List.of(beat("processing-sink", "running", NOW.minusSeconds(5), 3, NOW))));

    var sink = component(status(), "processing-sink");

    assertThat(sink.status()).isEqualTo(State.DELAYED);
    assertThat(sink.reason()).isEqualTo("DROPPING_DATA");
  }

  @Test
  void noBatchForTooLongDelaysAStreamOnlyWhileTheCollectorIsHealthy() {
    when(repository.heartbeats())
        .thenReturn(
            Optional.of(
                List.of(
                    beat(
                        "processing-source",
                        "running",
                        NOW.minusSeconds(5),
                        0,
                        NOW.minus(Duration.ofMinutes(6))))));

    assertThat(component(status(), "processing-source").reason()).isEqualTo("NO_RECENT_BATCH");

    when(repository.realtimeJob())
        .thenReturn(new JobLookup(true, Optional.of(job("paused", "paused"))));
    assertThat(component(status(), "processing-source").status()).isEqualTo(State.HEALTHY);
  }

  @Test
  void runningStreamOmitsErrorFromBeforeCurrentRun() {
    when(repository.heartbeats())
        .thenReturn(
            Optional.of(
                List.of(
                    new StreamHeartbeat(
                        "processing-source",
                        "run-new",
                        "running",
                        NOW.minusSeconds(30),
                        NOW.minusSeconds(5),
                        1L,
                        NOW.minusSeconds(20),
                        0L,
                        "StreamingQueryException: old",
                        NOW.minusSeconds(3600),
                        0))));

    assertThat(component(status(), "processing-source").details()).doesNotContainKey("last_error");
  }

  @Test
  void missingHeartbeatTableAndMissingRowAreUnknown() {
    when(repository.heartbeats()).thenReturn(Optional.empty());
    assertThat(component(status(), "processing-source").reason()).isEqualTo("NOT_INITIALISED");
    when(repository.heartbeats()).thenReturn(Optional.of(List.of()));
    assertThat(component(status(), "processing-sink").reason()).isEqualTo("NO_HEARTBEAT");
  }

  @Test
  void staleDataIsDelayedAndKeepsItsTimestamp() {
    when(freshness.current())
        .thenReturn(new Reading(Availability.KNOWN, NOW.minus(Duration.ofMinutes(11))));

    var data = component(status(), "data");

    assertThat(data.status()).isEqualTo(State.DELAYED);
    assertThat(data.last_seen_at()).isEqualTo(NOW.minus(Duration.ofMinutes(11)));
  }

  @Test
  void aStoreThatIsNotConnectedDoesNotCountAgainstTheOverallState() {
    when(freshness.current()).thenReturn(new Reading(Availability.NOT_CONNECTED, null));

    var status = status();

    assertThat(component(status, "data").reason()).isEqualTo("SOURCE_NOT_CONNECTED");
    assertThat(status.data_through()).isNull();
    assertThat(status.overall()).isEqualTo(State.HEALTHY);
  }

  @Test
  void anUnreachableStoreIsUnknown() {
    when(freshness.current()).thenReturn(new Reading(Availability.UNAVAILABLE, null));

    assertThat(component(status(), "data").reason()).isEqualTo("SOURCE_UNAVAILABLE");
    assertThat(status().overall()).isEqualTo(State.UNKNOWN);
  }
}
