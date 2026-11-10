import { useState } from 'react';
import { ConfirmDialog } from '../../../components/shared/ConfirmDialog';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { displayTime } from '../../../lib/display-time';
import { removeMember, revokeInvitation } from '../api/members.api';
import { TrashIcon } from '../../../components/shared/icons';
import { useWorkspaceMembers } from '../hooks/useWorkspaceMembers';
import type {
  WorkspaceInvitation,
  WorkspaceMember,
} from '../types/collaboration.types';

// Roles are changed on the Roles & permissions page; this table only shows them.
type PendingAction =
  | { kind: 'remove'; member: WorkspaceMember }
  | { kind: 'revoke'; invitation: WorkspaceInvitation };

const browserTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function MembersSection({ permissions }: { permissions: string[] }) {
  const { state, reload } = useWorkspaceMembers();
  const [pending, setPending] = useState<PendingAction | null>(null);
  const canRemove = permissions.includes('members.remove');
  const canInvite = permissions.includes('members.invite');

  async function runPendingAction(action: PendingAction) {
    if (action.kind === 'remove')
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
                    <td>{member.role_name}</td>
                    <td>
                      <div className="row-actions flex gap-[4px] justify-end flex-wrap">
                        {canRemove && !member.is_self && (
                          <button
                            type="button"
                            className="icon-btn danger"
                            aria-label={`Remove ${member.email}`}
                            title="Remove member"
                            onClick={() =>
                              setPending({ kind: 'remove', member })
                            }
                          >
                            <TrashIcon />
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
          successMessage={successMessage(pending)}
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
                <b>{invitation.email}</b> · {invitation.role_name} · expires{' '}
                {displayTime(invitation.expires_at, browserTimezone())}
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
  return action.kind === 'remove' ? 'Remove member' : 'Revoke invitation';
}

function confirmLabel(action: PendingAction) {
  return action.kind === 'remove' ? 'Remove member' : 'Revoke invitation';
}

function successMessage(action: PendingAction) {
  return action.kind === 'remove'
    ? `${action.member.email} was removed from the workspace.`
    : `The invitation for ${action.invitation.email} was revoked.`;
}

function confirmMessage(action: PendingAction) {
  if (action.kind === 'remove')
    return `${action.member.email} loses access to this workspace. They can be invited again later.`;
  return `The invitation for ${action.invitation.email} stops working. The code cannot be used again.`;
}
