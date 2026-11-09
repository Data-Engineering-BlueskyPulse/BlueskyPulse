package vn.blueskypulse.backend.modules.invitation.service;

import java.security.SecureRandom;
import java.util.Locale;
import org.springframework.stereotype.Component;

/** One-time invite codes: 120 random bits in Crockford base32, shown as 4 groups of 6. */
@Component
public class InviteCodes {
  private static final char[] ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ".toCharArray();
  private static final int LENGTH = 24;
  private final SecureRandom random = new SecureRandom();

  public String generate() {
    var code = new StringBuilder(LENGTH + 3);
    for (int i = 0; i < LENGTH; i++) {
      if (i > 0 && i % 6 == 0) code.append('-');
      code.append(ALPHABET[random.nextInt(ALPHABET.length)]);
    }
    return code.toString();
  }

  /** Canonical form that is hashed and compared; tolerant of case, spaces and dashes. */
  public String canonical(String code) {
    if (code == null) return "";
    return code.toUpperCase(Locale.ROOT)
        .replaceAll("[\\s-]", "")
        .replace('O', '0')
        .replace('I', '1')
        .replace('L', '1');
  }
}
