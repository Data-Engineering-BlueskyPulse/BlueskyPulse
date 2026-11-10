package vn.blueskypulse.backend.modules.auth.controller;

import jakarta.servlet.http.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.*;
import vn.blueskypulse.backend.modules.auth.dto.AuthDtos.*;
import vn.blueskypulse.backend.modules.permission.service.WorkspaceAccess;
import vn.blueskypulse.backend.modules.user.dto.UserDto;
import vn.blueskypulse.backend.modules.user.service.AccountService;
import vn.blueskypulse.backend.security.*;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {
  private final AccountService accounts;
  private final AuthenticationService auth;
  private final WorkspaceAccess access;

  public AuthController(
      AccountService accounts, AuthenticationService auth, WorkspaceAccess access) {
    this.accounts = accounts;
    this.auth = auth;
    this.access = access;
  }

  @GetMapping("/csrf")
  public CsrfDto csrf(CsrfToken token, HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return new CsrfDto(token.getToken(), token.getHeaderName());
  }

  @PostMapping("/register")
  @ResponseStatus(HttpStatus.CREATED)
  public UserDto register(@RequestBody Register body) {
    return accounts.register(body.email(), body.password(), body.display_name());
  }

  @PostMapping("/login")
  public SessionDto login(
      @RequestBody Login body, HttpServletRequest request, HttpServletResponse response) {
    return session(auth.login(body.email(), body.password(), request, response), response);
  }

  @GetMapping("/me")
  public SessionDto me(
      @AuthenticationPrincipal SessionPrincipal principal, HttpServletResponse response) {
    return session(principal, response);
  }

  @PutMapping("/me")
  public SessionDto updateMe(
      @AuthenticationPrincipal SessionPrincipal principal,
      @RequestBody UpdateProfile body,
      HttpServletResponse response) {
    accounts.updateDisplayName(principal.id(), body.display_name());
    return session(principal, response);
  }

  @PostMapping("/logout")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void logout(HttpServletRequest request, HttpServletResponse response) {
    auth.logout(request, response);
  }

  private SessionDto session(SessionPrincipal principal, HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return new SessionDto(
        accounts.getUser(principal.id()), access.membership(principal.id()).orElse(null));
  }
}
