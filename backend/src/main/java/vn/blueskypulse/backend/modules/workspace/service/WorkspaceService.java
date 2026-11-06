package vn.blueskypulse.backend.modules.workspace.service;

import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.transaction.support.TransactionTemplate;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.common.exception.Input;
import vn.blueskypulse.backend.modules.permission.service.Permission;
import vn.blueskypulse.backend.modules.permission.service.WorkspaceAccess;
import vn.blueskypulse.backend.modules.workspace.repository.WorkspaceRepository;
import vn.blueskypulse.backend.modules.workspace.dto.WorkspaceDtos.Pipeline;
import vn.blueskypulse.backend.modules.workspace.dto.WorkspaceDtos.WorkspaceDto;

@Service
public class WorkspaceService {
    private final WorkspaceRepository repository;
    private final WorkspaceAccess access;
    private final TransactionTemplate transaction;

    public WorkspaceService(WorkspaceRepository repository, WorkspaceAccess access,
                            TransactionTemplate transaction) {
        this.repository = repository;
        this.access = access;
        this.transaction = transaction;
    }

    public WorkspaceDto create(UUID user, String name) {
        String validName = Input.text("name", name, 1, 100);
        try {
            return transaction.execute(status -> {
                if (access.membership(user).isPresent()) {
                    throw workspaceExists();
                }
                repository.create(user, validName);
                return get(user);
            });
        } catch (DuplicateKeyException e) {
            throw workspaceExists();
        }
    }

    public WorkspaceDto get(UUID user) {
        var membership = access.require(user, Permission.WORKSPACE_READ);
        var details = repository.details(membership.id());
        return new WorkspaceDto(details.id(), details.name(), details.description(), membership.role(),
                membership.effective_permissions(), new Pipeline(details.pipelineId(), details.status()));
    }

    public WorkspaceDto update(UUID user, String name, String description) {
        String validName = Input.text("name", name, 1, 100);
        String validDescription = Input.text("description", description, 0, 500);
        return transaction.execute(status -> {
            var membership = access.require(user, Permission.WORKSPACE_UPDATE);
            repository.update(membership.id(), validName, validDescription);
            return get(user);
        });
    }

    private ApiException workspaceExists() {
        return new ApiException(409, "WORKSPACE_EXISTS", "Mỗi tài khoản chỉ có một workspace.");
    }
}
