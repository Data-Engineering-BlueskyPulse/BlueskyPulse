package vn.blueskypulse.backend.modules.auth.dto;

import vn.blueskypulse.backend.modules.permission.dto.MembershipDto;
import vn.blueskypulse.backend.modules.user.dto.UserDto;

public final class AuthDtos {
  private AuthDtos() {}

  public record Register(String email, String password, String display_name) {}

  public record Login(String email, String password) {}

  public record UpdateProfile(String display_name) {}

  public record SessionDto(UserDto user, MembershipDto workspace) {}

  public record CsrfDto(String token, String header_name) {}
}
