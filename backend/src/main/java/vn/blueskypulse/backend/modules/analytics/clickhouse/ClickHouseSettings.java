package vn.blueskypulse.backend.modules.analytics.clickhouse;

import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** Connection settings of the read-only analytics store; a blank URL means not connected. */
@Component
public class ClickHouseSettings {
  private final String url;
  private final String database;
  private final String username;
  private final String password;
  private final Duration connectTimeout;
  private final Duration queryTimeout;

  public ClickHouseSettings(
      @Value("${app.clickhouse.url:}") String url,
      @Value("${app.clickhouse.database:bluesky}") String database,
      @Value("${app.clickhouse.username:}") String username,
      @Value("${app.clickhouse.password:}") String password,
      @Value("${app.clickhouse.connect-timeout:3s}") Duration connectTimeout,
      @Value("${app.clickhouse.query-timeout:15s}") Duration queryTimeout) {
    this.url = url.strip().replaceAll("/+$", "");
    this.database = database;
    this.username = username;
    this.password = password;
    this.connectTimeout = connectTimeout;
    this.queryTimeout = queryTimeout;
  }

  public boolean isConfigured() {
    return !url.isEmpty();
  }

  public String url() {
    return url;
  }

  public String database() {
    return database;
  }

  public String username() {
    return username;
  }

  public String password() {
    return password;
  }

  public Duration connectTimeout() {
    return connectTimeout;
  }

  public Duration queryTimeout() {
    return queryTimeout;
  }
}
