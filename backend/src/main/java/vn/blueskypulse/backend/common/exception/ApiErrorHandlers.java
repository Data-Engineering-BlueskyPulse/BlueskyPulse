package vn.blueskypulse.backend.common.exception;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Map;
import org.springframework.dao.DataAccessException;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
public class ApiErrorHandlers {
  public record ErrorBody(String code, String message, Map<String, String> field_errors) {}

  public static void write(
      ObjectMapper mapper, HttpServletResponse response, int status, String code, String message)
      throws IOException {
    response.setStatus(status);
    response.setContentType("application/json");
    response.setHeader("Cache-Control", "no-store");
    mapper.writeValue(response.getOutputStream(), new ErrorBody(code, message, Map.of()));
  }

  @ExceptionHandler(ApiException.class)
  ResponseEntity<ErrorBody> api(ApiException e) {
    return ResponseEntity.status(e.status())
        .body(new ErrorBody(e.code(), e.getMessage(), e.fields()));
  }

  @ExceptionHandler(HttpMessageNotReadableException.class)
  ResponseEntity<ErrorBody> invalid() {
    return ResponseEntity.badRequest()
        .body(new ErrorBody("INVALID_REQUEST", "Invalid request.", Map.of()));
  }

  @ExceptionHandler({DataAccessException.class, CannotCreateTransactionException.class})
  ResponseEntity<ErrorBody> database() {
    return ResponseEntity.status(503)
        .body(
            new ErrorBody(
                "SERVICE_UNAVAILABLE", "The service is temporarily unavailable.", Map.of()));
  }
}
