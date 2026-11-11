package vn.blueskypulse.backend.modules.analytics.dto;

import java.time.Instant;

/** First and last stored time of a source, as reported to the dashboard. */
public record Bounds(Instant from, Instant to) {}
