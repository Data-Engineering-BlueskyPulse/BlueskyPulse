package vn.blueskypulse.backend.security;

import java.util.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.context.annotation.*;
import org.springframework.security.authentication.*;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.crypto.password.*;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.context.*;
import org.springframework.security.web.authentication.session.*;
import org.springframework.security.web.csrf.*;
import org.springframework.session.web.http.DefaultCookieSerializer;
import org.springframework.beans.factory.annotation.Value;
import vn.blueskypulse.backend.modules.user.repository.AccountRepository;
import vn.blueskypulse.backend.common.exception.ApiErrorHandlers;
@Configuration
public class SecurityConfig {
    @Bean PasswordEncoder passwordEncoder() {
        String id="pbkdf2@SpringSecurity_v5_8";
        return new DelegatingPasswordEncoder(id,Map.of(id,Pbkdf2PasswordEncoder.defaultsForSpringSecurity_v5_8()));
    }
    @Bean AuthenticationManager authenticationManager(AccountRepository accounts, PasswordEncoder encoder) {
        String dummy=encoder.encode(UUID.randomUUID().toString());
        return authentication -> {
            String email=authentication.getName().trim().toLowerCase(Locale.ROOT);
            var account=accounts.byEmail(email);
            boolean valid=encoder.matches((String) authentication.getCredentials(),account.map(AccountRepository.Account::passwordHash).orElse(dummy));
            if(!valid||account.isEmpty()) throw new BadCredentialsException("Invalid credentials");
            var a=account.get();
            return UsernamePasswordAuthenticationToken.authenticated(new SessionPrincipal(a.id(),a.email()),null,List.of());
        };
    }
    @Bean HttpSessionCsrfTokenRepository csrfTokenRepository() { return new HttpSessionCsrfTokenRepository(); }
    @Bean SecurityContextRepository contextRepository() { return new HttpSessionSecurityContextRepository(); }
    @Bean SessionAuthenticationStrategy sessionStrategy(HttpSessionCsrfTokenRepository csrf) {
        return new CompositeSessionAuthenticationStrategy(List.of(new ChangeSessionIdAuthenticationStrategy(),new CsrfAuthenticationStrategy(csrf)));
    }
    @Bean DefaultCookieSerializer cookieSerializer(@Value("${app.session.cookie-secure:false}") boolean secure) {
        var cookie=new DefaultCookieSerializer();cookie.setCookieName("BSPSESSION");cookie.setCookiePath("/");cookie.setUseHttpOnlyCookie(true);cookie.setSameSite("Lax");cookie.setUseSecureCookie(secure);return cookie;
    }
    @Bean SecurityFilterChain security(HttpSecurity http,ObjectMapper mapper,SecurityContextRepository contexts,HttpSessionCsrfTokenRepository csrf) throws Exception {
        return http
            .authorizeHttpRequests(a -> a.requestMatchers("/api/v1/health","/actuator/health","/actuator/health/**","/api/v1/auth/csrf","/api/v1/auth/register","/api/v1/auth/login","/api/v1/auth/logout").permitAll().anyRequest().authenticated())
            .csrf(c -> c.csrfTokenRepository(csrf))
            .securityContext(c -> c.securityContextRepository(contexts).requireExplicitSave(true))
            .requestCache(c -> c.disable()).formLogin(c -> c.disable()).httpBasic(c -> c.disable()).logout(c -> c.disable())
            .exceptionHandling(e -> e.authenticationEntryPoint((req,res,ex)->ApiErrorHandlers.write(mapper,res,401,"UNAUTHENTICATED","Vui lòng đăng nhập."))
                .accessDeniedHandler((req,res,ex)->ApiErrorHandlers.write(mapper,res,403,ex instanceof CsrfException ? "CSRF_INVALID":"FORBIDDEN",ex instanceof CsrfException ? "Phiên bảo vệ đã thay đổi. Vui lòng thử lại.":"Bạn không có quyền thực hiện thao tác này.")))
            .build();
    }
}
