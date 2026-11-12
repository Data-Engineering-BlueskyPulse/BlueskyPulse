package vn.blueskypulse.backend.integration;

import java.nio.file.Path;
import java.sql.SQLException;
import javax.sql.DataSource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.jdbc.datasource.init.ScriptUtils;

/**
 * Creates the tables the pipeline owns in the {@code public} schema, the way processing does: from
 * the real backend/db scripts, so tests see the same columns and checks as production.
 */
final class PipelineTables {
  private PipelineTables() {}

  /** Runs backend/db scripts, e.g. {@code "002_topic_dictionary.sql"}. */
  static void createFromBackendDb(DataSource dataSource, String... scripts) throws SQLException {
    var resources = new Resource[scripts.length];
    for (int i = 0; i < scripts.length; i++)
      resources[i] = new FileSystemResource(Path.of("db", scripts[i]));
    createInPublicSchema(dataSource, resources);
  }

  /** The collector's job table, which backend/db does not define. */
  static void createCollectorJob(DataSource dataSource) throws SQLException {
    createInPublicSchema(dataSource, new ClassPathResource("collector-job.sql"));
  }

  private static void createInPublicSchema(DataSource dataSource, Resource... scripts)
      throws SQLException {
    try (var connection = dataSource.getConnection()) {
      String appSchema = connection.getSchema();
      connection.setSchema("public");
      try {
        for (Resource script : scripts) ScriptUtils.executeSqlScript(connection, script);
      } finally {
        connection.setSchema(appSchema);
      }
    }
  }
}
