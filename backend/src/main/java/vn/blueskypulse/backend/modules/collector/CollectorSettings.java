package vn.blueskypulse.backend.modules.collector;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app.collector")
public record CollectorSettings(
    String jetstreamHost,
    String kafkaTopicLive,
    String kafkaTopicBackfill) {}
