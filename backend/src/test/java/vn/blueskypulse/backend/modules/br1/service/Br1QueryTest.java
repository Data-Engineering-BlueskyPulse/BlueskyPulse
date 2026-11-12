package vn.blueskypulse.backend.modules.br1.service;

import static org.assertj.core.api.Assertions.*;

import org.junit.jupiter.api.Test;
import org.springframework.util.LinkedMultiValueMap;
import vn.blueskypulse.backend.common.exception.ApiException;

class Br1QueryTest {
  LinkedMultiValueMap<String, String> params() {
    var p = new LinkedMultiValueMap<String, String>();
    p.add("kind", "topic");
    p.add("from", "2026-11-01T00:00:00Z");
    p.add("to", "2026-11-02T00:00:00Z");
    p.add("bucket", "hour");
    p.add("labels", "tech");
    return p;
  }

  @Test
  void ac03_rejectsUnknownRepeatedAndInvalidValues() {
    for (String[] change :
        new String[][] {
          {"timezone", "No/SuchZone"},
          {"from", "2026-11-01T00:00:01Z"},
          {"to", "2026-11-01T00:00:00Z"},
          {"bucket", "day"},
          {"workspace_id", "foreign"},
          {"kind", "anything"}
        }) {
      var p = params();
      p.set(change[0], change[1]);
      assertThatThrownBy(() -> Br1Query.parse(p, "series")).isInstanceOf(ApiException.class);
    }
    var repeated = params();
    repeated.add("kind", "hashtag");
    assertThatThrownBy(() -> Br1Query.parse(repeated, "series")).isInstanceOf(ApiException.class);
    var duplicate = params();
    duplicate.add("labels", "tech");
    assertThatThrownBy(() -> Br1Query.parse(duplicate, "series")).isInstanceOf(ApiException.class);
  }

  @Test
  void ac03_rejectsTooManyPointsBeforeGridAllocation() {
    var p = params();
    p.set("from", "2026-10-26T00:00:00Z");
    p.set("bucket", "minute");
    assertThatThrownBy(() -> Br1Query.parse(p, "series"))
        .isInstanceOf(ApiException.class)
        .hasMessageContaining("bucket");
  }

  @Test
  void ac03_rejectsNonIanaOffsetZones() {
    for (String zone : new String[] {"UTC+07:00", "Z", "+07:00", "SystemV/EST5"}) {
      var p = params();
      p.set("timezone", zone);
      assertThatThrownBy(() -> Br1Query.parse(p, "series")).isInstanceOf(ApiException.class);
    }
  }
}
