package vn.blueskypulse.backend.security;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import java.sql.SQLTransientConnectionException;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.transaction.CannotCreateTransactionException;

class SessionFailureFilterTest {
  private final ObjectMapper mapper = new ObjectMapper();

  @Test
  void ac14_sessionTransactionFailureReturnsSafeJson503() throws Exception {
    var response = new MockHttpServletResponse();
    invoke(
        response,
        (request, res) -> {
          throw new CannotCreateTransactionException(
              "private DB detail", new SQLTransientConnectionException("private SQL detail"));
        });
    assertThat(response.getStatus()).isEqualTo(503);
    assertThat(response.getContentType()).isEqualTo("application/json");
    assertThat(response.getHeader("Cache-Control")).isEqualTo("no-store");
    assertThat(mapper.readTree(response.getContentAsByteArray()).get("code").asText())
        .isEqualTo("SERVICE_UNAVAILABLE");
    assertThat(response.getContentAsString()).doesNotContain("private", "SQL", "Exception");
  }

  @Test
  void ac14_wrappedDataFailureReturns503() throws Exception {
    var response = new MockHttpServletResponse();
    invoke(
        response,
        (request, res) -> {
          throw new ServletException(
              new DataAccessResourceFailureException("database unavailable"));
        });
    assertThat(response.getStatus()).isEqualTo(503);
  }

  @Test
  void ac14_unrelatedFailureStillPropagates() {
    var failure = new IllegalStateException("unrelated");
    assertThatThrownBy(
            () ->
                invoke(
                    new MockHttpServletResponse(),
                    (request, response) -> {
                      throw failure;
                    }))
        .isSameAs(failure);
  }

  @Test
  void ac14_committedResponseIsNotOverwritten() throws Exception {
    var response = new MockHttpServletResponse();
    response.getWriter().write("already sent");
    response.flushBuffer();
    var failure = new CannotCreateTransactionException("database unavailable");
    assertThatThrownBy(
            () ->
                invoke(
                    response,
                    (request, res) -> {
                      throw failure;
                    }))
        .isSameAs(failure);
    assertThat(response.getContentAsString()).isEqualTo("already sent");
  }

  private void invoke(MockHttpServletResponse response, FilterChain chain) throws Exception {
    new SessionFailureFilter()
        .sessionFailureBoundary(mapper)
        .getFilter()
        .doFilter(new MockHttpServletRequest("GET", "/api/v1/auth/me"), response, chain);
  }
}
