package vn.blueskypulse.backend.modules.analytics.dto;

public record AnalyticsEnvelope<T>(T data, AnalyticsMeta meta) {}
