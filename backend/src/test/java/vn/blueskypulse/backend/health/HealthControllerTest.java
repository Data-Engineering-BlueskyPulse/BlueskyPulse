package vn.blueskypulse.backend.health;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
class HealthControllerTest {
  @Autowired MockMvc mvc;

  @Test
  void ac02_healthReturnsOnlyPublicProcessStatus() throws Exception {
    mvc.perform(get("/api/v1/health"))
        .andExpect(status().isOk())
        .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
        .andExpect(
            content()
                .json(
                    """
                {"status":"UP","service":"blueskypulse-backend"}
                """,
                    true));
  }

  @Test
  void ac14_probesAreAvailableWithDatabase() throws Exception {
    for (String probe : new String[] {"liveness", "readiness"}) {
      mvc.perform(get("/actuator/health/" + probe))
          .andExpect(status().isOk())
          .andExpect(
              content()
                  .json(
                      """
                    {"status":"UP"}
                    """,
                      true));
    }
  }

  @Test
  void ac02_environmentIsNotExposed() throws Exception {
    mvc.perform(get("/actuator/env")).andExpect(status().isUnauthorized());
  }
}
