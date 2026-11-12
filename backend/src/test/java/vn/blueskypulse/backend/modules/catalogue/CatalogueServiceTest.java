package vn.blueskypulse.backend.modules.catalogue;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.SQLException;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.BadSqlGrammarException;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.catalogue.repository.CatalogueRepository;
import vn.blueskypulse.backend.modules.catalogue.service.CatalogueService;
import vn.blueskypulse.backend.modules.permission.service.WorkspaceAccess;

class CatalogueServiceTest {
  @Test
  void aTableProcessingHasNotCreatedIsReportedAsNotInitialised() {
    var repository = mock(CatalogueRepository.class);
    when(repository.hashtags())
        .thenThrow(
            new BadSqlGrammarException(
                "list", "SELECT", new SQLException("relation does not exist")));
    var service =
        new CatalogueService(
            mock(WorkspaceAccess.class), null, repository, null, new ObjectMapper());

    assertThatThrownBy(() -> service.hashtags(UUID.randomUUID()))
        .isInstanceOfSatisfying(
            ApiException.class,
            failure -> {
              assertThat(failure.status()).isEqualTo(409);
              assertThat(failure.code()).isEqualTo("CATALOGUE_NOT_INITIALISED");
            });
  }
}
