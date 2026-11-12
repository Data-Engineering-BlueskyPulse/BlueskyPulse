package vn.blueskypulse.backend.modules.member.service;

import java.util.UUID;
import org.springframework.stereotype.Component;
import vn.blueskypulse.backend.modules.member.repository.MemberRepository;
import vn.blueskypulse.backend.modules.permission.service.Permission;
import vn.blueskypulse.backend.modules.permission.service.WorkspaceAccess;

/** Locks the actor's workspace for the current transaction, then re-checks the permission. */
@Component
public class WorkspaceLock {
  private final WorkspaceAccess access;
  private final MemberRepository members;

  public WorkspaceLock(WorkspaceAccess access, MemberRepository members) {
    this.access = access;
    this.members = members;
  }

  /**
   * Must run inside a transaction. The second check sees changes committed by a concurrent Admin
   * (for example a demotion of this actor) before this transaction got the lock.
   */
  public UUID lockWorkspaceOf(UUID actor, Permission permission) {
    UUID workspace = access.require(actor, permission).id();
    members.lockWorkspace(workspace);
    access.require(actor, workspace, permission);
    return workspace;
  }
}
