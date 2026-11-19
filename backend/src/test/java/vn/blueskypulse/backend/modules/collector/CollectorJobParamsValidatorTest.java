package vn.blueskypulse.backend.modules.collector;

import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class CollectorJobParamsValidatorTest {
  private final CollectorJobParamsValidator validator = new CollectorJobParamsValidator();

  @Test
  void acceptsCommitOperations() {
    validator.validate(
        Map.of("kinds", List.of("commit", "sync"), "operations", List.of("create", "delete")));
  }

  @Test
  void rejectsOperationsWithoutCommitKind() {
    assertThatThrownBy(
            () ->
                validator.validate(
                    Map.of("kinds", List.of("sync"), "operations", List.of("delete"))))
        .hasMessageContaining("add 'commit' to kinds");
  }
}
