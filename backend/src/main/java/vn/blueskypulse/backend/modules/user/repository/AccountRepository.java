package vn.blueskypulse.backend.modules.user.repository;

import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class AccountRepository {
  public record Account(UUID id, String email, String passwordHash, String displayName) {}

  private final JdbcClient jdbc;

  public AccountRepository(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  public Optional<Account> findByEmail(String email) {
    return jdbc.sql(
            "SELECT id,email,password_hash,display_name FROM app.user_account WHERE email=:email")
        .param("email", email)
        .query(Account.class)
        .optional();
  }

  public Optional<Account> findById(UUID id) {
    return jdbc.sql("SELECT id,email,password_hash,display_name FROM app.user_account WHERE id=:id")
        .param("id", id)
        .query(Account.class)
        .optional();
  }

  public void insert(Account account) {
    jdbc.sql(
            "INSERT INTO app.user_account(id,email,password_hash,display_name) VALUES(:id,:email,:hash,:name)")
        .param("id", account.id())
        .param("email", account.email())
        .param("hash", account.passwordHash())
        .param("name", account.displayName())
        .update();
  }

  public void updateDisplayName(UUID id, String displayName) {
    jdbc.sql("UPDATE app.user_account SET display_name=:name WHERE id=:id")
        .param("id", id)
        .param("name", displayName)
        .update();
  }
}
