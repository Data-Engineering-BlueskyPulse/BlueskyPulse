package vn.blueskypulse.backend.modules.languages.service;

import static org.assertj.core.api.Assertions.*;

import org.junit.jupiter.api.Test;
import org.springframework.util.LinkedMultiValueMap;
import vn.blueskypulse.backend.common.exception.ApiException;

class LanguageQueryTest {
  static LinkedMultiValueMap<String, String> parameters() {
    var values = new LinkedMultiValueMap<String, String>();
    values.add("from", "2026-11-01T00:30:00Z");
    values.add("to", "2026-11-01T01:30:00Z");
    values.add("langs", "en");
    return values;
  }

  @Test
  void keepsClippedMinuteBoundsAndUsesInternalHourBuckets() {
    var query = LanguageQuery.comparison(parameters());
    assertThat(query.window().bucket()).isEqualTo("hour");
    assertThat(query.window().from().toString()).isEqualTo("2026-11-01T00:30:00Z");
    assertThat(query.langs()).containsExactly("en");
  }

  @Test
  void rejectsUnknownNamesDuplicateSelectionAndRepeatedScalars() {
    for (String key : new String[] {"langs", "bucket", "workspace_id", "from"}) {
      var values = parameters();
      values.add(key, key.equals("langs") ? "en" : "bad");
      assertThatThrownBy(() -> LanguageQuery.comparison(values))
          .isInstanceOfSatisfying(
              ApiException.class, error -> assertThat(error.status()).isEqualTo(400));
    }
    var empty = parameters();
    empty.remove("langs");
    assertThatThrownBy(() -> LanguageQuery.comparison(empty)).isInstanceOf(ApiException.class);
    var tooMany = parameters();
    for (int i = 0; i < 5; i++) tooMany.add("langs", "x" + i);
    assertThatThrownBy(() -> LanguageQuery.comparison(tooMany)).isInstanceOf(ApiException.class);
  }
}
