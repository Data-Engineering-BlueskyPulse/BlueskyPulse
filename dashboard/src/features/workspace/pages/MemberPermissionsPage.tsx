import { useState } from 'react';
import { Link } from 'react-router';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { saveMemberPermissions } from '../api/members.api';
import { ActionNotes } from '../components/RolesSection';
import { useMemberPermissions } from '../hooks/useMemberPermissions';
import { actionGroups, actionLabel, roleLabel } from '../lib/action-labels';
import {
  customisedCodes,
  draftFromActions,
  isActionAllowed,
  resetDraft,
  setOverride,
  type OverrideDraft,
} from '../lib/override-rules';
import type {
  ActionState,
  MemberPermissions,
  OverrideState,
} from '../types/collaboration.types';

export function MemberPermissionsPage({
  membershipId,
}: {
  membershipId: string;
}) {
  const { state, reload, setReady } = useMemberPermissions(membershipId);
  return (
    <div className="settings-page flex flex-col gap-[20px] max-w-[980px]">
      <header className="page-heading">
        <Link className="btn-ghost sm" to="/workspace/settings">
          Back to workspace settings
        </Link>
        <h1>Member permissions</h1>
      </header>
      {state.status === 'loading' && (
        <p role="status" className="muted">
          Loading permissions…
        </p>
      )}
      {state.status === 'failed' && (
        <div className="panel-state flex flex-col gap-[10px] items-start">
          <FormFeedback error={state.error} />
          <button type="button" className="btn btn-sec" onClick={reload}>
            Retry permissions
          </button>
        </div>
      )}
      {state.status === 'ready' && (
        <PermissionsEditor permissions={state.permissions} onSaved={setReady} />
      )}
    </div>
  );
}

function PermissionsEditor({
  permissions,
  onSaved,
}: {
  permissions: MemberPermissions;
  onSaved: (saved: MemberPermissions) => void;
}) {
  const isUser = permissions.role === 'USER';
  const [draft, setDraft] = useState<OverrideDraft>(() =>
    draftFromActions(permissions.actions),
  );
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [savedNotice, setSavedNotice] = useState(false);
  const saved = draftFromActions(permissions.actions);
  const isChanged = JSON.stringify(draft) !== JSON.stringify(saved);
  const byCode = new Map(permissions.actions.map((a) => [a.code, a]));

  function choose(code: string, value: OverrideState) {
    setSavedNotice(false);
    setDraft((current) =>
      setOverride(permissions.actions, current, code, value),
    );
  }

  async function save() {
    setIsBusy(true);
    setError(undefined);
    try {
      onSaved(await saveMemberPermissions(permissions.membership_id, draft));
      setSavedNotice(true);
    } catch (failure) {
      setError(failure);
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <section className="card settings-section" aria-labelledby="perm-title">
      <h2 id="perm-title">{permissions.email}</h2>
      <p className="note">
        Role: {roleLabel(permissions.role)}.{' '}
        {isUser
          ? 'Choose Inherit to follow the role, or Allow or Deny to customise one action. Changing the role later clears these choices.'
          : 'Admins always have every permission. Change the role to customise access.'}
      </p>
      {actionGroups.map((group) => (
        <fieldset key={group.title} className="permission-group">
          <legend>{group.title}</legend>
          {group.codes.map((code) => {
            const action = byCode.get(code);
            if (!action) return null;
            return (
              <ActionRow
                key={code}
                action={action}
                value={draft[code]}
                isEditable={isUser && action.overridable}
                onChoose={(value) => choose(code, value)}
              />
            );
          })}
        </fieldset>
      ))}
      <FormFeedback error={error} />
      {savedNotice && !isChanged && <p role="status">Permissions saved.</p>}
      {isChanged && (
        <p role="status" className="note">
          You have unsaved changes.
        </p>
      )}
      {isUser && (
        <div className="preference-actions flex flex-wrap gap-[12px] mt-[20px]">
          <button
            type="button"
            className="btn"
            disabled={isBusy || !isChanged}
            onClick={() => void save()}
          >
            {isBusy ? 'Saving…' : 'Save permissions'}
          </button>
          <button
            type="button"
            className="btn btn-sec"
            disabled={isBusy || !customisedCodes(draft).length}
            onClick={() => {
              setSavedNotice(false);
              setDraft(resetDraft(draft));
            }}
          >
            Reset to role defaults
          </button>
        </div>
      )}
    </section>
  );
}

const choices: { value: OverrideState; label: string }[] = [
  { value: 'INHERIT', label: 'Inherit' },
  { value: 'ALLOW', label: 'Allow' },
  { value: 'DENY', label: 'Deny' },
];

function ActionRow({
  action,
  value,
  isEditable,
  onChoose,
}: {
  action: ActionState;
  value: OverrideState | undefined;
  isEditable: boolean;
  onChoose: (value: OverrideState) => void;
}) {
  const current = value ?? action.override;
  const isAllowed = isActionAllowed(action, current);
  return (
    <div className="permission-row">
      <div>
        <b id={`action-${action.code}`}>{actionLabel(action.code)}</b>
        <p className="note">
          Role default: {action.role_default ? 'Yes' : 'No'}
          {current !== 'INHERIT' && isEditable && (
            <span className="pill prop">Customised</span>
          )}
        </p>
        <ActionNotes action={action} />
      </div>
      {isEditable ? (
        <div
          className="seg"
          role="group"
          aria-labelledby={`action-${action.code}`}
        >
          {choices.map((choice) => (
            <button
              key={choice.value}
              type="button"
              aria-pressed={current === choice.value}
              onClick={() => onChoose(choice.value)}
            >
              {choice.label}
            </button>
          ))}
        </div>
      ) : (
        <p className="muted">
          {action.overridable ? 'Fixed for Admins' : 'Controlled by role'}
        </p>
      )}
      <p className={isAllowed ? 'pill' : 'pill warn'}>
        {isAllowed ? 'Allowed' : 'Not allowed'}
      </p>
    </div>
  );
}
