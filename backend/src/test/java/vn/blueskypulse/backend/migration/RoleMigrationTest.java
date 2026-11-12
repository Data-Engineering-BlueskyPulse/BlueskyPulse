package vn.blueskypulse.backend.migration;

import static org.assertj.core.api.Assertions.*;

import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.jdbc.DataSourceProperties;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * Runs V1+V2 with real-looking data, then V3, on a private database so the shared test schema is
 * left alone.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class RoleMigrationTest {
  private static final String MIGRATIONS = "classpath:db/migration/postgresql";

  @Autowired DataSourceProperties testDatabase;
  @Autowired JdbcClient admin;

  private String database;
  private DriverManagerDataSource dataSource;

  @BeforeEach
  void createPrivateDatabase() {
    database = "role_migration_" + UUID.randomUUID().toString().replace("-", "");
    admin.sql("CREATE DATABASE " + database).update();
    String url = testDatabase.getUrl().replaceFirst("/[^/?]+(?=\\?|$)", "/" + database);
    dataSource =
        new DriverManagerDataSource(url, testDatabase.getUsername(), testDatabase.getPassword());
  }

  @AfterEach
  void dropPrivateDatabase() {
    admin.sql("DROP DATABASE IF EXISTS " + database + " WITH (FORCE)").update();
  }

  @Test
  void backfillsBuiltInRolesAndMovesMembershipsAndInvitations() {
    Flyway.configure()
        .dataSource(dataSource)
        .locations(MIGRATIONS)
        .schemas("app")
        .defaultSchema("app")
        .target("2")
        .load()
        .migrate();
    var jdbc = JdbcClient.create(dataSource);
    UUID adminA = user(jdbc, "admin-a@example.com");
    UUID userA = user(jdbc, "user-a@example.com");
    UUID adminB = user(jdbc, "admin-b@example.com");
    UUID workspaceA = workspace(jdbc, "A", adminA);
    UUID workspaceB = workspace(jdbc, "B", adminB);
    member(jdbc, adminA, workspaceA, "ADMIN");
    UUID userMembership = member(jdbc, userA, workspaceA, "USER");
    member(jdbc, adminB, workspaceB, "ADMIN");
    jdbc.sql(
            "INSERT INTO app.permission_override(membership_id,permission_code,effect)"
                + " VALUES(:id,'evidence.read','DENY')")
        .param("id", userMembership)
        .update();
    UUID invitation = UUID.randomUUID();
    jdbc.sql(
            "INSERT INTO app.workspace_invitation(id,workspace_id,email,role,code_hash,status,"
                + "invited_by,expires_at) VALUES(:id,:w,'new@example.com','USER','hash','PENDING',"
                + ":by,CURRENT_TIMESTAMP + INTERVAL '7' DAY)")
        .param("id", invitation)
        .param("w", workspaceA)
        .param("by", adminA)
        .update();

    Flyway.configure()
        .dataSource(dataSource)
        .locations(MIGRATIONS)
        .schemas("app")
        .defaultSchema("app")
        .load()
        .migrate();

    assertThat(count(jdbc, "SELECT COUNT(*) FROM app.workspace_role")).isEqualTo(4);
    assertThat(
            jdbc.sql(
                    "SELECT builtin_code FROM app.workspace_role WHERE workspace_id=:w"
                        + " ORDER BY builtin_code")
                .param("w", workspaceA)
                .query(String.class)
                .list())
        .containsExactly("ADMIN", "USER");
    assertThat(roleOf(jdbc, adminA)).isEqualTo("ADMIN");
    assertThat(roleOf(jdbc, userA)).isEqualTo("USER");
    assertThat(roleOf(jdbc, adminB)).isEqualTo("ADMIN");
    assertThat(
            jdbc.sql(
                    "SELECT r.builtin_code FROM app.workspace_invitation i"
                        + " JOIN app.workspace_role r ON r.id=i.role_id WHERE i.id=:id")
                .param("id", invitation)
                .query(String.class)
                .single())
        .isEqualTo("USER");
    Set<String> userPermissions =
        jdbc.sql(
                "SELECT p.permission_code FROM app.workspace_role_permission p"
                    + " JOIN app.workspace_role r ON r.id=p.role_id"
                    + " WHERE r.workspace_id=:w AND r.builtin_code='USER'")
            .param("w", workspaceA)
            .query(String.class)
            .set();
    assertThat(userPermissions)
        .containsExactlyInAnyOrder(
            "analytics.read",
            "evidence.read",
            "workspace.read",
            "topics.read",
            "hashtags.read",
            "watchlists.read");
    assertThat(
            count(
                jdbc,
                "SELECT COUNT(*) FROM app.workspace_role_permission p JOIN"
                    + " app.workspace_role r ON r.id=p.role_id WHERE r.builtin_code='ADMIN'"))
        .as("Admin permissions are not stored")
        .isZero();
    assertThat(count(jdbc, "SELECT COUNT(*) FROM app.permission_override"))
        .as("legacy overrides are kept, unused")
        .isEqualTo(1);
    assertThatThrownBy(
            () -> jdbc.sql("SELECT role FROM app.workspace_membership").query().listOfRows())
        .isInstanceOf(Exception.class);
    assertThatThrownBy(
            () -> jdbc.sql("SELECT role FROM app.workspace_invitation").query().listOfRows())
        .isInstanceOf(Exception.class);
    List<String> names =
        jdbc
            .sql("SELECT name FROM app.workspace_role WHERE workspace_id=:w")
            .param("w", workspaceB)
            .query(String.class)
            .list()
            .stream()
            .sorted()
            .collect(Collectors.toList());
    assertThat(names).containsExactly("Admin", "User");
  }

  private static long count(JdbcClient jdbc, String sql) {
    return jdbc.sql(sql).query(Long.class).single();
  }

  private static String roleOf(JdbcClient jdbc, UUID user) {
    return jdbc.sql(
            "SELECT r.builtin_code FROM app.workspace_membership m"
                + " JOIN app.workspace_role r ON r.id=m.role_id WHERE m.user_id=:u")
        .param("u", user)
        .query(String.class)
        .single();
  }

  private static UUID user(JdbcClient jdbc, String email) {
    UUID id = UUID.randomUUID();
    jdbc.sql(
            "INSERT INTO app.user_account(id,email,password_hash,display_name)"
                + " VALUES(:id,:email,'hash','Demo')")
        .param("id", id)
        .param("email", email)
        .update();
    return id;
  }

  private static UUID workspace(JdbcClient jdbc, String name, UUID owner) {
    UUID id = UUID.randomUUID();
    jdbc.sql("INSERT INTO app.workspace(id,name,created_by) VALUES(:id,:name,:owner)")
        .param("id", id)
        .param("name", name)
        .param("owner", owner)
        .update();
    return id;
  }

  private static UUID member(JdbcClient jdbc, UUID user, UUID workspace, String role) {
    UUID id = UUID.randomUUID();
    jdbc.sql(
            "INSERT INTO app.workspace_membership(id,user_id,workspace_id,role)"
                + " VALUES(:id,:u,:w,:role)")
        .param("id", id)
        .param("u", user)
        .param("w", workspace)
        .param("role", role)
        .update();
    return id;
  }
}
