package vn.blueskypulse.backend;

import java.time.Clock;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import vn.blueskypulse.backend.modules.collector.CollectorSettings;

@SpringBootApplication
@EnableConfigurationProperties(CollectorSettings.class)
public class BlueskyPulseApplication {
  public static void main(String[] args) {
    SpringApplication.run(BlueskyPulseApplication.class, args);
  }

  @Bean
  public Clock clock() {
    return Clock.systemUTC();
  }
}
