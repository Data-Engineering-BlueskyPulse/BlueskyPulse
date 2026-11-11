package vn.blueskypulse.backend.modules.analytics.clickhouse;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import vn.blueskypulse.backend.common.exception.ApiException;

/** Talks to the ClickHouse HTTP interface, the same way the processing service does. */
@Component
public class HttpClickHouseClient implements ClickHouseClient {
  private static final Logger log = LoggerFactory.getLogger(HttpClickHouseClient.class);
  private static final Pattern PARAMETER_NAME = Pattern.compile("[a-z][a-z0-9_]*");
  private static final int LOGGED_ERROR_LENGTH = 500;

  private final ClickHouseSettings settings;
  private final ObjectMapper mapper;
  private final HttpClient http;

  public HttpClickHouseClient(ClickHouseSettings settings, ObjectMapper mapper) {
    this.settings = settings;
    this.mapper = mapper;
    this.http = HttpClient.newBuilder().connectTimeout(settings.connectTimeout()).build();
  }

  @Override
  public List<JsonNode> query(String sql, Map<String, String> parameters) {
    if (!settings.isConfigured())
      throw new ApiException(409, "SOURCE_NOT_CONNECTED", "No data source connected.");
    var request =
        HttpRequest.newBuilder(address(parameters))
            .timeout(settings.queryTimeout())
            .header("X-ClickHouse-User", settings.username())
            .header("X-ClickHouse-Key", settings.password())
            // The format is part of the statement because a read-only user cannot change settings.
            .POST(HttpRequest.BodyPublishers.ofString(sql + "\nFORMAT JSONEachRow"))
            .build();
    return send(request);
  }

  private List<JsonNode> send(HttpRequest request) {
    try {
      var response = http.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
      if (response.statusCode() != 200) {
        log.warn(
            "ClickHouse query failed with HTTP {}: {}",
            response.statusCode(),
            loggable(response.body()));
        throw unavailable();
      }
      return rows(response.body());
    } catch (IOException failure) {
      log.warn("ClickHouse request failed: {}", failure.toString());
      throw unavailable();
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
      throw unavailable();
    }
  }

  private URI address(Map<String, String> parameters) {
    var query = new StringBuilder("database=").append(encode(settings.database()));
    parameters.forEach(
        (name, value) -> {
          if (!PARAMETER_NAME.matcher(name).matches())
            throw new IllegalArgumentException("Invalid ClickHouse parameter name: " + name);
          query.append("&param_").append(name).append('=').append(encode(value));
        });
    return URI.create(settings.url() + "/?" + query);
  }

  private List<JsonNode> rows(String body) throws IOException {
    var rows = new ArrayList<JsonNode>();
    for (String line : body.split("\n")) if (!line.isBlank()) rows.add(mapper.readTree(line));
    return rows;
  }

  /** One bounded line, so a server error cannot forge or flood log entries. */
  private static String loggable(String serverError) {
    String oneLine = serverError.replaceAll("\\s+", " ");
    return oneLine.substring(0, Math.min(oneLine.length(), LOGGED_ERROR_LENGTH));
  }

  private static String encode(String value) {
    return URLEncoder.encode(value, StandardCharsets.UTF_8);
  }

  private static ApiException unavailable() {
    return new ApiException(
        503, "SOURCE_UNAVAILABLE", "The analytics source is temporarily unavailable.");
  }
}
