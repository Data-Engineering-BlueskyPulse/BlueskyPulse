package vn.blueskypulse.backend.modules.workspace.repository;

import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import vn.blueskypulse.backend.modules.role.repository.RoleRepository;

@Repository
public class WorkspaceRepository {
  public record Details(UUID id, String name, String description, UUID pipelineId, String status) {}

  private final JdbcClient jdbc;
  private final RoleRepository roles;

  public WorkspaceRepository(JdbcClient jdbc, RoleRepository roles) {
    this.jdbc = jdbc;
    this.roles = roles;
  }

  public Details details(UUID workspace) {
    return jdbc.sql(
            """
                SELECT w.id, w.name, w.description, p.id pipeline_id, p.status
                FROM app.workspace w JOIN app.pipeline_binding p ON p.workspace_id=w.id
                WHERE w.id=:id
                """)
        .param("id", workspace)
        .query(Details.class)
        .single();
  }

  public UUID create(UUID user, String name) {
    UUID workspace = UUID.randomUUID();
    jdbc.sql("INSERT INTO app.workspace(id,name,created_by) VALUES(:id,:name,:user)")
        .param("id", workspace)
        .param("name", name)
        .param("user", user)
        .update();
    UUID adminRole = roles.seedBuiltInRoles(workspace);
    jdbc.sql(
            """
                INSERT INTO app.workspace_membership(id,user_id,workspace_id,role_id)
                VALUES(:id,:user,:workspace,:role)
                """)
        .param("id", UUID.randomUUID())
        .param("user", user)
        .param("workspace", workspace)
        .param("role", adminRole)
        .update();
    jdbc.sql("INSERT INTO app.pipeline_binding(id,workspace_id) VALUES(:id,:workspace)")
        .param("id", UUID.randomUUID())
        .param("workspace", workspace)
        .update();
    return workspace;
  }

  public void update(UUID id, String name, String description) {
    jdbc.sql("UPDATE app.workspace SET name=:name,description=:description WHERE id=:id")
        .param("id", id)
        .param("name", name)
        .param("description", description)
        .update();
  }
}
