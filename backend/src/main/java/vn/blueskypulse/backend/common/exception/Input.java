package vn.blueskypulse.backend.common.exception;

import jakarta.validation.Validator;
import jakarta.validation.constraints.Email;
import java.text.Normalizer;
import java.util.Locale;
import java.util.Map;
import org.springframework.stereotype.Component;

@Component
public final class Input {
  private record EmailValue(@Email String value) {}

  private final Validator validator;

  public Input(Validator validator) {
    this.validator = validator;
  }

  public static String text(String field, String value, int min, int max) {
    String result = value == null ? "" : Normalizer.normalize(value.trim(), Normalizer.Form.NFC);
    int length = result.codePointCount(0, result.length());
    if (length < min || length > max)
      throw invalid(field, "Length must be between " + min + " and " + max + " characters.");
    return result;
  }

  public String email(String value) {
    String result = value == null ? "" : value.trim().toLowerCase(Locale.ROOT);
    if (result.isEmpty()
        || result.length() > 254
        || !result.chars().allMatch(c -> c < 128)
        || !validator.validate(new EmailValue(result)).isEmpty())
      throw invalid("email", "Invalid email address.");
    return result;
  }

  public static String password(String value) {
    int length = value == null ? 0 : value.codePointCount(0, value.length());
    if (length < 12 || length > 128)
      throw invalid("password", "Password must be between 12 and 128 characters.");
    return value;
  }

  private static ApiException invalid(String field, String message) {
    return new ApiException(
        400, "VALIDATION_ERROR", "Please check your information.", Map.of(field, message));
  }
}
