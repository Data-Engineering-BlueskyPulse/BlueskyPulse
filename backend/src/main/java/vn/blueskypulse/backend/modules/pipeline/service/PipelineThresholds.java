package vn.blueskypulse.backend.modules.pipeline.service;

import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** How old a signal may get before a stage counts as delayed or stopped. */
@Component
public record PipelineThresholds(Duration streamStale, Duration batchIdle, Duration dataStale) {

  public PipelineThresholds(
      @Value("${app.pipeline.stream-stale:90s}") Duration streamStale,
      @Value("${app.pipeline.batch-idle:5m}") Duration batchIdle,
      @Value("${app.pipeline.data-stale:10m}") Duration dataStale) {
    this.streamStale = streamStale;
    this.batchIdle = batchIdle;
    this.dataStale = dataStale;
  }
}
