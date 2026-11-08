package vn.blueskypulse.backend.modules.authors.domain;

import static org.assertj.core.api.Assertions.*;

import org.junit.jupiter.api.Test;

class AuthorMetricsTest {
  @Test
  void preservesZeroNewPostsAndRejectsUnsafeOrImpossibleCounts() {
    assertThat(new AuthorMetrics(0, 4, 1).newPosts()).isZero();
    assertThatThrownBy(() -> new AuthorMetrics(-1, 0, 0))
        .isInstanceOf(AuthorMetrics.NumericRangeException.class);
    assertThatThrownBy(() -> new AuthorMetrics(0, 9007199254740992L, 0))
        .isInstanceOf(AuthorMetrics.NumericRangeException.class);
    assertThatThrownBy(() -> new AuthorMetrics(1, 1, 2))
        .isInstanceOf(AuthorMetrics.NumericRangeException.class);
  }
}
