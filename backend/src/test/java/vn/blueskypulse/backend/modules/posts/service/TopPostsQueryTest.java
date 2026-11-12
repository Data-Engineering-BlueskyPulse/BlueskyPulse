package vn.blueskypulse.backend.modules.posts.service;

import static org.assertj.core.api.Assertions.*;

import org.junit.jupiter.api.Test;
import org.springframework.util.LinkedMultiValueMap;
import vn.blueskypulse.backend.common.exception.ApiException;

class TopPostsQueryTest {
  static LinkedMultiValueMap<String, String> parameters() {
    var parameters = new LinkedMultiValueMap<String, String>();
    parameters.add("from", "2026-11-01T00:00:00Z");
    parameters.add("to", "2026-11-01T02:00:00Z");
    return parameters;
  }

  @Test
  void acceptsRankingDefaultsAndSevenDayMinuteGrainWithoutPlotBudget() {
    var parameters = parameters();
    parameters.set("from", "2026-10-26T00:00:00Z");
    parameters.set("to", "2026-11-02T00:00:00Z");
    var query = TopPostsQuery.ranking(parameters);
    assertThat(query.scope()).isEqualTo("all");
    assertThat(query.window().bucket()).isEqualTo("minute");
    assertThat(query.weights().like()).isEqualTo(1);
  }

  @Test
  void rejectsUnsafeWeightsRepeatedAndUnsupportedParameters() {
    for (String invalid : new String[] {"-1", "1.5", "NaN", "Infinity", "1e2", "101", ""}) {
      var parameters = parameters();
      parameters.set("weight_like", invalid);
      assertThatThrownBy(() -> TopPostsQuery.ranking(parameters))
          .isInstanceOfSatisfying(
              ApiException.class, exception -> assertThat(exception.status()).isEqualTo(400));
    }
    for (String field : new String[] {"bucket", "workspace_id", "lang", "offset", "subject_uri"}) {
      var parameters = parameters();
      parameters.add(field, "invalid");
      assertThatThrownBy(() -> TopPostsQuery.ranking(parameters))
          .isInstanceOfSatisfying(
              ApiException.class, exception -> assertThat(exception.status()).isEqualTo(400));
    }
    var repeated = parameters();
    repeated.add("from", repeated.getFirst("from"));
    assertThatThrownBy(() -> TopPostsQuery.ranking(repeated))
        .isInstanceOfSatisfying(
            ApiException.class, exception -> assertThat(exception.status()).isEqualTo(400));
    var zero = parameters();
    for (String type : new String[] {"like", "repost", "reply", "quote"})
      zero.set("weight_" + type, "0");
    assertThatThrownBy(() -> TopPostsQuery.ranking(zero))
        .isInstanceOfSatisfying(
            ApiException.class, exception -> assertThat(exception.status()).isEqualTo(400));
  }

  @Test
  void validatesScopeAndDetailUriWithoutDecodingDelimiters() {
    var parameters = parameters();
    parameters.set("scope", "topic");
    assertThatThrownBy(() -> TopPostsQuery.ranking(parameters))
        .isInstanceOfSatisfying(
            ApiException.class, exception -> assertThat(exception.status()).isEqualTo(400));
    parameters.set("label", "tech");
    assertThat(TopPostsQuery.ranking(parameters).label()).isEqualTo("tech");
    for (String uri :
        new String[] {
          "https://evil.test",
          "at://did:plc:test/app.bsky.feed.post/a%2Fb",
          "at://did:plc:test/app.bsky.feed.post/a?x=1",
          "at://did:plc:test/app.bsky.feed.post/"
        }) {
      parameters.set("subject_uri", uri);
      assertThatThrownBy(() -> TopPostsQuery.detail(parameters))
          .isInstanceOfSatisfying(
              ApiException.class, exception -> assertThat(exception.status()).isEqualTo(400));
    }
    parameters.set("subject_uri", "at://did:plc:test/app.bsky.feed.post/p0");
    assertThat(TopPostsQuery.detail(parameters).subjectUri()).endsWith("/p0");
  }
}
