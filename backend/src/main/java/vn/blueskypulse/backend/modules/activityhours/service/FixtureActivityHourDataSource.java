package vn.blueskypulse.backend.modules.activityhours.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.time.*;
import java.util.*;
import org.springframework.core.io.ClassPathResource;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.activityhours.domain.ActivityHourSnapshot;
import vn.blueskypulse.backend.modules.activityhours.domain.ActivityHourSnapshot.*;
import vn.blueskypulse.backend.modules.activityhours.dto.ActivityHourDtos.*;
import vn.blueskypulse.backend.modules.analytics.dto.SourceDescriptor;

public final class FixtureActivityHourDataSource implements ActivityHourDataSource {
  public record Row(Instant from, long posts, long interactions) {}

  public record CoverageRule(Instant from, Instant to, String status, String reason) {}

  public record Dataset(
      String id,
      Instant from,
      Instant to,
      Catalogue catalogue,
      List<Row> rows,
      List<CoverageRule> tech_gaps,
      List<Interval> hashtag_tracking) {}

  private final Dataset dataset;

  public FixtureActivityHourDataSource(ObjectMapper mapper) {
    this(read(mapper));
  }

  public FixtureActivityHourDataSource(Dataset input) {
    dataset =
        new Dataset(
            input.id(),
            input.from(),
            input.to(),
            new Catalogue(
                List.copyOf(input.catalogue().languages()),
                List.copyOf(input.catalogue().hashtags()),
                List.copyOf(input.catalogue().topics())),
            List.copyOf(input.rows()),
            List.copyOf(input.tech_gaps()),
            List.copyOf(input.hashtag_tracking()));
    validate();
  }

  public SourceDescriptor describe() {
    return new SourceDescriptor(true, dataset.id(), dataset.from(), dataset.to());
  }

  public Catalogue catalogue() {
    return dataset.catalogue();
  }

  public ActivityHourSnapshot load(ActivityHourQuery query) {
    var scope = query.scope();
    List<Label> labels =
        switch (scope.kind()) {
          case "topic" -> catalogue().topics();
          case "language" -> catalogue().languages();
          case "hashtag" -> catalogue().hashtags();
          default -> List.of();
        };
    if (!scope.kind().equals("all")
        && labels.stream().noneMatch(label -> label.id().equals(scope.value())))
      throw new ApiException(404, "LABEL_NOT_FOUND", "Choose a value from the activity catalogue.");
    var boundsErrors = new LinkedHashMap<String, String>();
    if (query.window().from().isBefore(dataset.from()))
      boundsErrors.put("from", "Use the advertised fixture bounds.");
    if (query.window().to().isAfter(dataset.to()))
      boundsErrors.put("to", "Use the advertised fixture bounds.");
    if (!boundsErrors.isEmpty())
      throw new ApiException(
          400,
          "FIXTURE_WINDOW_OUT_OF_RANGE",
          "Choose a window within the demo fixture.",
          boundsErrors);
    var rows = new HashMap<Instant, Row>();
    dataset.rows().forEach(row -> rows.put(row.from(), row));
    var hours = new ArrayList<Hour>();
    for (Instant time = query.window().from();
        time.isBefore(query.window().to());
        time = time.plusSeconds(3600)) {
      String status = "complete", reason = null;
      if (scope.kind().equals("topic") && scope.value().equals("unobserved")) {
        status = "unknown";
        reason = "COVERAGE_UNKNOWN";
      } else if (scope.kind().equals("topic"))
        for (var rule : dataset.tech_gaps())
          if (!time.isBefore(rule.from())
              && time.isBefore(rule.to())
              && (!scope.value().equals("quiet") || rule.status().equals("unknown"))) {
            status = rule.status();
            reason = rule.reason();
          }
      if (scope.kind().equals("hashtag")) {
        status = ActivityHourSnapshot.tracking(dataset.hashtag_tracking(), time);
        reason =
            switch (status) {
              case "partial" -> "TRACKING_BOUNDARY";
              case "outside_tracking" -> "OUTSIDE_TRACKING";
              default -> null;
            };
      }
      boolean empty =
          scope.kind().equals("language") && scope.value().equals("unknown")
              || scope.kind().equals("topic")
                  && Set.of("quiet", "unobserved").contains(scope.value());
      var row = rows.get(time);
      hours.add(
          new Hour(
              time,
              row == null || empty ? 0 : row.posts(),
              row == null || empty ? 0 : row.interactions(),
              status,
              reason));
    }
    return new ActivityHourSnapshot(scope, hours);
  }

  private void validateBounds() {
    if (dataset.id() == null
        || !dataset.from().isBefore(dataset.to())
        || dataset.from().getEpochSecond() % 3600 != 0
        || dataset.to().getEpochSecond() % 3600 != 0)
      throw new IllegalArgumentException("Invalid fixture bounds.");
  }

  private void validate() {
    validateBounds();
    validateCountRows();
    validateCoverageRules();
    validateTrackingIntervals();
  }

  private void validateCountRows() {
    var times = new HashSet<Instant>();
    for (var row : dataset.rows())
      if (row.posts() < 0
          || row.interactions() < 0
          || !times.add(row.from())
          || row.from().isBefore(dataset.from())
          || !row.from().isBefore(dataset.to())
          || row.from().getNano() != 0
          || row.from().getEpochSecond() % 3600 != 0)
        throw new IllegalArgumentException("Invalid fixture count row.");
  }

  private void validateCoverageRules() {
    var covered = new HashSet<Instant>();
    for (var rule : dataset.tech_gaps()) {
      if (!rule.from().isBefore(rule.to())
          || rule.from().isBefore(dataset.from())
          || rule.to().isAfter(dataset.to())
          || rule.from().getNano() != 0
          || rule.to().getNano() != 0
          || rule.from().getEpochSecond() % 3600 != 0
          || rule.to().getEpochSecond() % 3600 != 0
          || !(rule.status().equals("partial") && rule.reason().equals("PENDING_ENRICHMENT")
              || rule.status().equals("unknown") && rule.reason().equals("SOURCE_GAP")))
        throw new IllegalArgumentException("Invalid fixture coverage rule.");
      for (var time = rule.from(); time.isBefore(rule.to()); time = time.plusSeconds(3600))
        if (!covered.add(time))
          throw new IllegalArgumentException("Overlapping fixture coverage rules.");
    }
  }

  private void validateTrackingIntervals() {
    for (var interval : dataset.hashtag_tracking())
      if (!interval.from().isBefore(interval.to())
          || interval.from().isBefore(dataset.from())
          || interval.to().isAfter(dataset.to()))
        throw new IllegalArgumentException("Invalid tracking interval.");
  }

  private static Dataset read(ObjectMapper mapper) {
    try (var input =
        new ClassPathResource("fixtures/activity-hours-demo-v1.json").getInputStream()) {
      return parse(mapper, input);
    } catch (IOException error) {
      throw new IllegalStateException("Cannot load activity hours fixture.", error);
    }
  }

  static Dataset parse(ObjectMapper mapper, java.io.InputStream input) throws IOException {
    var tree = mapper.readTree(input);
    for (var row : tree.path("rows"))
      for (String field : List.of("posts", "interactions"))
        if (!row.path(field).isIntegralNumber())
          throw new IOException("Fixture counts must be JSON integers.");
    return mapper
        .readerFor(Dataset.class)
        .with(com.fasterxml.jackson.databind.DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)
        .with(
            com.fasterxml.jackson.databind.DeserializationFeature
                .FAIL_ON_MISSING_CREATOR_PROPERTIES)
        .without(com.fasterxml.jackson.databind.DeserializationFeature.ACCEPT_FLOAT_AS_INT)
        .readValue(tree.traverse(mapper));
  }
}
