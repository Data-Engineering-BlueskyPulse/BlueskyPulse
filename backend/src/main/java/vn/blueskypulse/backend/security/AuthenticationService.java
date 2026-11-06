package vn.blueskypulse.backend.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Service;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.authentication.session.SessionAuthenticationStrategy;
import org.springframework.security.web.authentication.logout.SecurityContextLogoutHandler;
import org.springframework.security.web.csrf.HttpSessionCsrfTokenRepository;
import vn.blueskypulse.backend.common.exception.ApiException;

@Service
public class AuthenticationService {
    private final AuthenticationManager manager;
    private final SessionAuthenticationStrategy strategy;
    private final SecurityContextRepository contexts;
    private final HttpSessionCsrfTokenRepository csrf;

    public AuthenticationService(AuthenticationManager manager, SessionAuthenticationStrategy strategy,
                                 SecurityContextRepository contexts, HttpSessionCsrfTokenRepository csrf) {
        this.manager = manager;
        this.strategy = strategy;
        this.contexts = contexts;
        this.csrf = csrf;
    }

    public SessionPrincipal login(String email, String password, HttpServletRequest request,
                                  HttpServletResponse response) {
        if (email == null || password == null || email.length() > 300
                || password.codePointCount(0, password.length()) > 128) {
            throw invalidCredentials();
        }
        try {
            var authentication = manager.authenticate(
                    UsernamePasswordAuthenticationToken.unauthenticated(email, password));
            strategy.onAuthentication(authentication, request, response);
            var context = SecurityContextHolder.createEmptyContext();
            context.setAuthentication(authentication);
            SecurityContextHolder.setContext(context);
            contexts.saveContext(context, request, response);
            return (SessionPrincipal) authentication.getPrincipal();
        } catch (BadCredentialsException e) {
            throw invalidCredentials();
        }
    }

    public void logout(HttpServletRequest request, HttpServletResponse response) {
        csrf.saveToken(null, request, response);
        var handler = new SecurityContextLogoutHandler();
        handler.setSecurityContextRepository(contexts);
        handler.logout(request, response, SecurityContextHolder.getContext().getAuthentication());
    }

    private ApiException invalidCredentials() {
        return new ApiException(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng.");
    }
}
