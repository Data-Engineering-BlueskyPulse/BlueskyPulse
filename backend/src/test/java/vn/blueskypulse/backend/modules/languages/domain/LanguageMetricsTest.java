package vn.blueskypulse.backend.modules.languages.domain;

import static org.assertj.core.api.Assertions.*;

import org.junit.jupiter.api.Test;

class LanguageMetricsTest {
  @Test
  void derivesRatiosFromWholeWindowCounts() {
    var metrics = new LanguageMetrics(2, 3, 2, 3, 2);
    assertThat(metrics.average()).isEqualTo(1.0);
    assertThat(metrics.responseRate()).isCloseTo(2.0 / 3, within(1e-12));
    assertThat(new LanguageMetrics(0, 0, 0, 0, 0).responseRate()).isNull();
    assertThat(new LanguageMetrics(1, 1, 1, 0, 0).responseRate()).isZero();
  }

  @Test
  void rejectsUnsafeCountsAndImpossibleResponseDenominators() {
    assertThatThrownBy(() -> new LanguageMetrics(0, 9007199254740992L, 0, 0, 0))
        .isInstanceOf(LanguageMetrics.NumericRangeException.class);
    assertThatThrownBy(() -> new LanguageMetrics(0, 1, 1, 1, 2))
        .isInstanceOf(LanguageMetrics.NumericRangeException.class);
    assertThatThrownBy(() -> LanguageMetrics.safeSum(9007199254740991L, 1))
        .isInstanceOf(LanguageMetrics.NumericRangeException.class);
  }
}
