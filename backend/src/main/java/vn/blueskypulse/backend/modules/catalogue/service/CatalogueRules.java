package vn.blueskypulse.backend.modules.catalogue.service;

import java.text.Normalizer;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;
import vn.blueskypulse.backend.common.exception.ApiException;

/**
 * Normalises catalogue input exactly as the processing service does (hashtags.py, topics.py,
 * watchlists.py), because the pipeline rejects a snapshot that holds a non-normalised rule. The
 * shared cases in catalogue-normalisation.json are checked by both code bases.
 */
public final class CatalogueRules {
  public static final int MAX_ID_LENGTH = 64;
  public static final int MAX_NAME_LENGTH = 100;
  public static final int MAX_HASHTAG_LENGTH = 100;
  public static final int MAX_KEYWORD_LENGTH = 256;
  public static final int MAX_RULES_PER_KIND = 100;

  private static final Pattern ID = Pattern.compile("[a-z][a-z0-9_-]*");

  /** Python's sorted() orders strings by code point, which differs from UTF-16 order. */
  private static final Comparator<String> BY_CODE_POINT =
      (left, right) -> Arrays.compare(left.codePoints().toArray(), right.codePoints().toArray());

  private CatalogueRules() {}

  public static String id(String field, String value) {
    if (value == null || value.length() > MAX_ID_LENGTH || !ID.matcher(value).matches())
      throw invalid(
          field,
          "Start with a lowercase letter and use only a-z, 0-9, _ or -, up to "
              + MAX_ID_LENGTH
              + " characters.");
    return value;
  }

  public static String name(String field, String value) {
    String name = strip(value == null ? "" : value);
    int length = name.codePointCount(0, name.length());
    if (length < 1 || length > MAX_NAME_LENGTH)
      throw invalid(field, "Enter a name of 1 to " + MAX_NAME_LENGTH + " characters.");
    return name;
  }

  public static String hashtag(String field, String value) {
    String stripped = strip(value == null ? "" : value);
    if (stripped.startsWith("#")) stripped = stripped.substring(1);
    String tag = Normalizer.normalize(stripped.toLowerCase(Locale.ROOT), Normalizer.Form.NFC);
    if (tag.isEmpty()
        || tag.startsWith("#")
        || tag.codePoints().anyMatch(CatalogueRules::isSpace)
        || tag.codePointCount(0, tag.length()) > MAX_HASHTAG_LENGTH)
      throw invalid(
          field, "Enter one hashtag without spaces, up to " + MAX_HASHTAG_LENGTH + " characters.");
    return tag;
  }

  public static String keyword(String field, String value) {
    String lowered =
        Normalizer.normalize(
            (value == null ? "" : value).toLowerCase(Locale.ROOT), Normalizer.Form.NFC);
    var words = new StringBuilder();
    var word = new StringBuilder();
    lowered
        .codePoints()
        .forEach(
            codePoint -> {
              if (!isSpace(codePoint)) word.appendCodePoint(codePoint);
              else if (!word.isEmpty()) {
                words.append(words.isEmpty() ? "" : " ").append(word);
                word.setLength(0);
              }
            });
    if (!word.isEmpty()) words.append(words.isEmpty() ? "" : " ").append(word);
    String keyword = words.toString();
    if (keyword.isEmpty() || keyword.codePointCount(0, keyword.length()) > MAX_KEYWORD_LENGTH)
      throw invalid(field, "Enter keywords of 1 to " + MAX_KEYWORD_LENGTH + " characters each.");
    return keyword;
  }

  public static List<String> keywords(String field, List<String> values) {
    return rules(field, values, CatalogueRules::keyword);
  }

  public static List<String> hashtags(String field, List<String> values) {
    return rules(field, values, CatalogueRules::hashtag);
  }

  /** Normalised, de-duplicated and sorted, as the processing CLI stores rule lists. */
  private static List<String> rules(
      String field, List<String> values, java.util.function.BinaryOperator<String> normalise) {
    if (values == null) return List.of();
    if (values.size() > MAX_RULES_PER_KIND)
      throw invalid(field, "Use at most " + MAX_RULES_PER_KIND + " entries.");
    return values.stream()
        .map(value -> normalise.apply(field, value))
        .distinct()
        .sorted(BY_CODE_POINT)
        .toList();
  }

  /** The characters Python's str.isspace(), str.strip() and str.split() treat as whitespace. */
  private static boolean isSpace(int codePoint) {
    return Character.isWhitespace(codePoint)
        || Character.isSpaceChar(codePoint)
        || codePoint == 0x85;
  }

  private static String strip(String value) {
    int start = 0;
    int end = value.length();
    while (start < end && isSpace(value.codePointAt(start)))
      start += Character.charCount(value.codePointAt(start));
    while (end > start && isSpace(value.codePointBefore(end)))
      end -= Character.charCount(value.codePointBefore(end));
    return value.substring(start, end);
  }

  private static ApiException invalid(String field, String message) {
    return new ApiException(
        400, "VALIDATION_ERROR", "Please check your information.", Map.of(field, message));
  }
}
