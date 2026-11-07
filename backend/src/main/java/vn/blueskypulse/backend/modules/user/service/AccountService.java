package vn.blueskypulse.backend.modules.user.service;

import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import vn.blueskypulse.backend.common.exception.*;
import vn.blueskypulse.backend.modules.user.dto.UserDto;
import vn.blueskypulse.backend.modules.user.repository.AccountRepository;

@Service
public class AccountService {
  private final AccountRepository accounts;
  private final PasswordEncoder encoder;
  private final Input input;

  public AccountService(AccountRepository accounts, PasswordEncoder encoder, Input input) {
    this.accounts = accounts;
    this.encoder = encoder;
    this.input = input;
  }

  public UserDto register(String email, String password, String name) {
    String normalizedEmail = input.email(email),
        normalizedName = Input.text("display_name", name, 2, 80);
    String hash = encoder.encode(Input.password(password));
    var a = new AccountRepository.Account(UUID.randomUUID(), normalizedEmail, hash, normalizedName);
    try {
      accounts.insert(a);
    } catch (DuplicateKeyException e) {
      throw new ApiException(409, "EMAIL_EXISTS", "This email is already registered.");
    }
    return dto(a);
  }

  public UserDto user(UUID id) {
    return dto(
        accounts
            .byId(id)
            .orElseThrow(() -> new ApiException(401, "UNAUTHENTICATED", "Please sign in.")));
  }

  private UserDto dto(AccountRepository.Account a) {
    return new UserDto(a.id(), a.email(), a.displayName());
  }
}
