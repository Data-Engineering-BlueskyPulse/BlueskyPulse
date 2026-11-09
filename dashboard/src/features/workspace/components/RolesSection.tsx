import { useEffect, useState } from 'react';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { getRoles } from '../api/members.api';
import { actionGroups, actionLabel } from '../lib/action-labels';
import type { RoleAction } from '../types/collaboration.types';

// Roles are fixed. This is a reference of what each role grants by default.
export function RolesSection() {
  const [actions, setActions] = useState<RoleAction[] | null>(null);
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    const controller = new AbortController();
    getRoles(controller.signal)
      .then((roles) => setActions(roles.actions))
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(failure);
      });
    return () => controller.abort();
  }, []);
  const byCode = new Map(actions?.map((action) => [action.code, action]));
  return (
    <section className="card settings-section" aria-labelledby="roles-title">
      <h2 id="roles-title">Roles</h2>
      <p className="note">
        Roles are fixed: Admin and User. To give one User more or less access,
        open Permissions for that member.
      </p>
      <FormFeedback error={error} />
      {actions && (
        <div
          className="tbl-wrap"
          tabIndex={0}
          role="region"
          aria-label="Roles table scroll area"
        >
          <table aria-label="Role defaults">
            <thead>
              <tr>
                <th scope="col">Action</th>
                <th scope="col">Admin</th>
                <th scope="col">User</th>
                <th scope="col">Notes</th>
              </tr>
            </thead>
            {actionGroups.map((group) => (
              <tbody key={group.title}>
                <tr className="group-row">
                  <th scope="colgroup" colSpan={4}>
                    {group.title}
                  </th>
                </tr>
                {group.codes.map((code) => {
                  const action = byCode.get(code);
                  if (!action) return null;
                  return (
                    <tr key={code}>
                      <th scope="row">{actionLabel(code)}</th>
                      <td>{action.admin ? 'Yes' : 'No'}</td>
                      <td>{action.user ? 'Yes' : 'No'}</td>
                      <td>
                        <ActionNotes action={action} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </section>
  );
}

export function ActionNotes({
  action,
}: {
  action: Pick<RoleAction, 'overridable' | 'available' | 'requires'>;
}) {
  return (
    <span className="pills flex gap-[6px] flex-wrap">
      {!action.overridable && <span className="pill">Admin only</span>}
      {!action.available && (
        <span className="pill prop">Feature not available yet</span>
      )}
      {action.requires && action.overridable && (
        <span className="pill">Needs {actionLabel(action.requires)}</span>
      )}
    </span>
  );
}
