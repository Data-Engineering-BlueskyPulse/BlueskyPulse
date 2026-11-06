package vn.blueskypulse.backend.security;

import java.io.IOException;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.*;
import org.springframework.core.Ordered;
import org.springframework.dao.DataAccessException;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.web.filter.OncePerRequestFilter;
import vn.blueskypulse.backend.common.exception.ApiErrorHandlers;
@Configuration
public class SessionFailureFilter {
    @Bean FilterRegistrationBean<OncePerRequestFilter> sessionFailureBoundary(ObjectMapper mapper) {
        var filter=new OncePerRequestFilter() {
            @Override protected void doFilterInternal(HttpServletRequest request,HttpServletResponse response,FilterChain chain) throws ServletException,IOException {
                try { chain.doFilter(request,response); }
                catch(RuntimeException | ServletException e) {
                    Throwable cause=e;
                    while (cause != null && !(cause instanceof DataAccessException)
                            && !(cause instanceof CannotCreateTransactionException)) {
                        cause = cause.getCause();
                    }
                    if(cause==null || response.isCommitted()) throw e;
                    response.reset();ApiErrorHandlers.write(mapper,response,503,"SERVICE_UNAVAILABLE","Dịch vụ tạm thời không khả dụng.");
                }
            }
        };
        var registration=new FilterRegistrationBean<OncePerRequestFilter>(filter);registration.setOrder(Ordered.HIGHEST_PRECEDENCE+10);return registration;
    }
}
