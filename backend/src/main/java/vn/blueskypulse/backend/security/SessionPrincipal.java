package vn.blueskypulse.backend.security;

import java.io.Serializable;
import java.security.Principal;
import java.util.UUID;

public record SessionPrincipal(UUID id, String email) implements Serializable, Principal {
  private static final long serialVersionUID = 1L;

  @Override
  public String getName() {
    return id.toString();
  }
}
