package vn.blueskypulse.backend.modules.languages.domain;

public record LanguageMetrics(
    long newPosts, long activePosts, long activeAuthors, long interactions, long respondedPosts) {
  public static final long MAX_SAFE_INTEGER = 9007199254740991L;

  public LanguageMetrics {
    for (long count :
        new long[] {newPosts, activePosts, activeAuthors, interactions, respondedPosts})
      if (count < 0 || count > MAX_SAFE_INTEGER) throw new NumericRangeException();
    if (respondedPosts > activePosts || activeAuthors > activePosts)
      throw new NumericRangeException();
  }

  public Double average() {
    return activePosts == 0 ? null : (double) interactions / activePosts;
  }

  public Double responseRate() {
    return activePosts == 0 ? null : (double) respondedPosts / activePosts;
  }

  public static long safeSum(long left, long right) {
    if (left < 0 || right < 0 || left > MAX_SAFE_INTEGER || right > MAX_SAFE_INTEGER - left)
      throw new NumericRangeException();
    return left + right;
  }

  public static final class NumericRangeException extends RuntimeException {
    public NumericRangeException() {
      super("Language counts exceed the supported numeric range.");
    }
  }
}
