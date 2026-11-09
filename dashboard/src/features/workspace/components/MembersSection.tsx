import { useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../auth/hooks/auth-context';
import { ConfirmDialog } from '../../../components/shared/ConfirmDialog';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { displayTime } from '../../../lib/display-time';
import {
  changeMemberRole,
  removeMember,
  revokeInvitation,
} from '../api/members.api';
import { useWorkspaceMembers } from '../hooks/useWorkspaceMembers';
import { roleLabel } from '../lib/action-labels';
import type {
  Role,
  WorkspaceInvitation,
  WorkspaceMember,
} from '../types/collaboration.types';

type PendingAction =
  | { kind: 'role'; member: WorkspaceMember; role: Role }
  | { kind: 'remove'; member: WorkspaceMember }
  | { kind: 'revoke'; invitation: WorkspaceInvitation };

const browserTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function MembersSection({ permissions }: { permissions: string[] }) {
  const { refresh } = useAuth();
  const { state, reload } = useWorkspaceMembers();
  const [pending, setPending] = useState<PendingAction | null>(null);
  const canAssignRole = permissions.includes('members.assign_role');
  const canRemove = permissions.includes('members.remove');
  const canInvite = permissions.includes('members.invite');
  const canReadPermissions = permissions.includes('permissions.read');

  async function runPendingAction(action: PendingAction) {
    if (action.kind === 'role') {
      await changeMemberRole(action.member.membership_id, action.role);
      // Your own role decides what this page may show next.
      if (action.member.is_self) await refresh();
    } else if (action.kind === 'remove')
      await removeMember(action.member.membership_id);
    else await revokeInvitation(action.invitation.id);
    reload();
  }

  return (
    <section className="card settings-section" aria-labelledby="members-title">
      <h2 id="members-title">Members</h2>
      {state.status === 'loading' && (
        <p role="status" className="muted">
          Loading members…
        </p>
      )}
      {state.status === 'failed' && (
        <div className="panel-state flex flex-col gap-[10px] items-start">
          <FormFeedback error={state.error} />
          <button type="button" className="btn btn-sec" onClick={reload}>
            Retry members
          </button>
        </div>
      )}
      {state.status === 'ready' && (
        <>
          <div
            className="tbl-wrap members-table"
            tabIndex={0}
            role="region"
            aria-label="Members table scroll area"
          >
            <table aria-label="Workspace members">
              <thead>
                <tr>
                  <th scope="col">Email</th>
                  <th scope="col">Name</th>
                  <th scope="col">Role</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {state.members.map((member) => (
                  <tr key={member.membership_id}>
                    <th scope="row">
                      {member.email}{' '}
                      {member.is_self && <span className="pill">You</span>}
                    </th>
                    <td>{member.display_name}</td>
                    <td>
                      {canAssignRole ? (
                        <select
                          aria-label={`Role for ${member.email}`}
                          value={member.role}
                          onChange={(event) =>
                            setPending({
                              kind: 'role',
                              member,
                              role: event.target.value as Role,
                            })
                          }
                        >
                          <option value="ADMIN">Admin</option>
                          <option value="USER">User</option>
                        </select>
                      ) : (
                        roleLabel(member.role)
                      )}
                      {member.has_overrides && (
                        <span className="pill prop">Customised</span>
                      )}
                    </td>
                    <td>
                      <div className="row-actions flex gap-[4px] justify-end flex-wrap">
                        {canReadPermissions && member.role === 'USER' && (
                          <Link
                            className="btn-ghost sm"
                            to={`/workspace/members/${encodeURIComponent(member.membership_id)}/permissions`}
                          >
                            Permissions
                            <span className="sr-only"> for {member.email}</span>
                          </Link>
                        )}
                        {canRemove && !member.is_self && (
                          <button
                            type="button"
                            className="btn-ghost sm danger"
                            onClick={() =>
                              setPending({ kind: 'remove', member })
                            }
                          >
                            Remove
                            <span className="sr-only"> {member.email}</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PendingInvitationsList
            invitations={state.invitations}
            canRevoke={canInvite}
            onRevoke={(invitation) =>
              setPending({ kind: 'revoke', invitation })
            }
          />
        </>
      )}
      {pending && (
        <ConfirmDialog
          title={confirmTitle(pending)}
          confirmLabel={confirmLabel(pending)}
          onConfirm={() => runPendingAction(pending)}
          onClose={() => setPending(null)}
        >
          <p>{confirmMessage(pending)}</p>
        </ConfirmDialog>
      )}
    </section>
  );
}

function PendingInvitationsList({
  invitations,
  canRevoke,
  onRevoke,
}: {
  invitations: WorkspaceInvitation[];
  canRevoke: boolean;
  onRevoke: (invitation: WorkspaceInvitation) => void;
}) {
  return (
    <div className="pending-invitations">
      <h3>Pending invitations</h3>
      {invitations.length ? (
        <ul>
          {invitations.map((invitation) => (
            <li key={invitation.id}>
              <span>
                <b>{invitation.email}</b> · {roleLabel(invitation.role)} ·
                expires {displayTime(invitation.expires_at, browserTimezone())}
              </span>
              {canRevoke && (
                <button
                  type="button"
                  className="btn-ghost sm danger"
                  onClick={() => onRevoke(invitation)}
                >
                  Revoke<span className="sr-only"> {invitation.email}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">
          No pending invitations. Use Invite user in the header to add someone.
        </p>
      )}
    </div>
  );
}

function confirmTitle(action: PendingAction) {
  if (action.kind === 'role') return 'Change role';
  return action.kind === 'remove' ? 'Remove member' : 'Revoke invitation';
}

function confirmLabel(action: PendingAction) {
  if (action.kind === 'role') return `Make ${roleLabel(action.role)}`;
  return action.kind === 'remove' ? 'Remove member' : 'Revoke invitation';
}

function confirmMessage(action: PendingAction) {
  if (action.kind === 'role')
    return `${action.member.email} becomes ${roleLabel(action.role)}. Any custom permissions for this member are cleared.`;
  if (action.kind === 'remove')
    return `${action.member.email} loses access to this workspace and its custom permissions. They can be invited again later.`;
  return `The invitation for ${action.invitation.email} stops working. The code cannot be used again.`;
}
