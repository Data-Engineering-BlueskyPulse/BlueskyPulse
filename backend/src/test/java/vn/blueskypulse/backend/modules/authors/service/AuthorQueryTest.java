package vn.blueskypulse.backend.modules.authors.service;

import static org.assertj.core.api.Assertions.*;

import org.junit.jupiter.api.Test;
import org.springframework.util.LinkedMultiValueMap;
import vn.blueskypulse.backend.common.exception.ApiException;

class AuthorQueryTest {
  static LinkedMultiValueMap<String, String> parameters() {
    var values = new LinkedMultiValueMap<String, String>();
    values.add("topic_id", "tech");
    values.add("from", "2026-11-01T00:30:00Z");
    values.add("to", "2026-11-01T01:30:00Z");
    return values;
  }

  @Test
  void keepsExactClippedBoundsAndRankingDefaults() {
    var query = AuthorQuery.ranking(parameters());
    assertThat(query.window().from().toString()).isEqualTo("2026-11-01T00:30:00Z");
    assertThat(query.window().bucket()).isEqualTo("hour");
    assertThat(query.metric()).isEqualTo("interaction_count");
    assertThat(query.topN()).isEqualTo(10);
  }

  @Test
  void rejectsUnsupportedRepeatedAndMissingFields() {
    for (String field :
        new String[] {
          "topic_id", "bucket", "scope", "author_did", "workspace_id", "metric", "top_n"
        }) {
      var values = parameters();
      values.add(field, "invalid");
      assertThatThrownBy(() -> AuthorQuery.ranking(values))
          .isInstanceOfSatisfying(
              ApiException.class, error -> assertThat(error.status()).isEqualTo(400));
    }
    var values = parameters();
    values.remove("topic_id");
    assertThatThrownBy(() -> AuthorQuery.ranking(values)).isInstanceOf(ApiException.class);
  }

  @Test
  void validatesOpaqueDidAndSeriesOnlyParameters() {
    var values = parameters();
    values.add("author_did", "did:web:example.com%3A3000:users:alice");
    assertThat(AuthorQuery.series(values).authorDid()).isEqualTo(values.getFirst("author_did"));
    for (String did :
        new String[] {
          "", "alice", "did:plc:", "did:plc:a b", "did:web:bad%xx", "did:plc:" + "a".repeat(505)
        }) {
      values.set("author_did", did);
      assertThatThrownBy(() -> AuthorQuery.series(values)).isInstanceOf(ApiException.class);
    }
    values.set("author_did", "did:plc:a");
    values.add("metric", "interaction_count");
    assertThatThrownBy(() -> AuthorQuery.series(values)).isInstanceOf(ApiException.class);
  }
}
