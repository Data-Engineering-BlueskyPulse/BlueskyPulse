package vn.blueskypulse.backend.modules.authors.domain;

public record AuthorMetrics(long newPosts, long interactions, long distinctEngagers) {
  private static final long MAX_SAFE_INTEGER = 9007199254740991L;

  public AuthorMetrics {
    for (long count : new long[] {newPosts, interactions, distinctEngagers})
      if (count < 0 || count > MAX_SAFE_INTEGER) throw new NumericRangeException();
    if (distinctEngagers > interactions) throw new NumericRangeException();
  }

  public static final class NumericRangeException extends RuntimeException {
    public NumericRangeException() {
      super("Author counts exceed the supported numeric range.");
    }
  }
}
