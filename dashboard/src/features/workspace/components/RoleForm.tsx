import { useEffect, useState, type FormEvent } from 'react';
import { ConfirmDialog } from '../../../components/shared/ConfirmDialog';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import {
  MultiSelectCombobox,
  type ComboboxOption,
} from '../../../components/shared/MultiSelectCombobox';
import { createRole, deleteRole, updateRole } from '../api/roles.api';
import { useRoleDraft } from '../hooks/useRoleDraft';
import { sameSet } from '../lib/permission-groups';
import { PermissionGroups } from './PermissionGroups';
import type {
  ActionInfo,
  RoleDetail,
  RoleWrite,
  WorkspaceMember,
} from '../types/collaboration.types';

export type SavedRole = {
  saved: RoleDetail;
  // Everyone whose role may have changed, so the page can refresh your own session.
  affectedUserIds: Set<string>;
};

// Form of one role, or of a new role when `detail` is null. Remounted per role.
export function RoleForm({
  detail,
  actions,
  members,
  onSaved,
  onDeleted,
  onCancelNew,
  onDirtyChange,
}: {
  detail: RoleDetail | null;
  actions: ActionInfo[];
  members: WorkspaceMember[];
  onSaved: (result: SavedRole) => void;
  onDeleted: () => void;
  onCancelNew: () => void;
  onDirtyChange: (isDirty: boolean) => void;
}) {
  const isNew = detail === null;
  const { draft, baseline, isChanged, change, discard, markSaved } =
    useRoleDraft(detail);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [isDiscarding, setIsDiscarding] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [current, setCurrent] = useState<RoleDetail | null>(detail);
  const canEditDetails = isNew || Boolean(current?.can_edit_details);
  const canEditPermissions = isNew || Boolean(current?.can_edit_permissions);
  const isDirty = isChanged;
  useEffect(() => onDirtyChange(isDirty), [isDirty, onDirtyChange]);

  const memberOptions: ComboboxOption[] = members.map((member) => ({
    id: member.membership_id,
    label: member.email,
    detail: member.display_name,
    hint:
      current && member.role_id === current.id
        ? undefined
        : `Currently: ${member.role_name}`,
  }));
  // The User role cannot drop people; they leave it by joining another role.
  const lockedIds = current?.kind === 'USER' ? baseline.memberIds : [];

  function buildWrite(): RoleWrite {
    const write: RoleWrite = { member_ids: draft.memberIds };
    if (canEditDetails) {
      write.name = draft.name;
      write.description = draft.description;
    }
    if (canEditPermissions) write.permissions = [...draft.permissions];
    return write;
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (isBusy) return;
    setIsBusy(true);
    setError(undefined);
    try {
      const before = new Set(current?.assigned_users.map((u) => u.user_id));
      const result = current
        ? await updateRole(current.id, buildWrite())
        : await createRole(buildWrite());
      result.assigned_users.forEach((user) => before.add(user.user_id));
      markSaved(result);
      setCurrent(result);
      onSaved({ saved: result, affectedUserIds: before });
    } catch (failure) {
      setError(failure);
    } finally {
      setIsBusy(false);
    }
  }

  const defaults = current?.default_permissions;
  const isAtDefaults =
    !defaults || sameSet(draft.permissions, new Set(defaults));
  const title = current ? `${current.name} permissions` : 'New role';

  return (
    <form
      className="role-form flex flex-col gap-[20px]"
      onSubmit={(event) => void save(event)}
      aria-busy={isBusy}
    >
      <header className="role-form-header">
        <h2 className="role-form-title">{title}</h2>
        <div className="role-form-actions">
          {defaults && (
            <button
              type="button"
              className="btn-ghost sm"
              disabled={isBusy || isAtDefaults}
              onClick={() => change({ permissions: new Set(defaults) })}
            >
              Reset to Default
            </button>
          )}
          {current?.can_delete && (
            <button
              type="button"
              className="btn-ghost sm danger"
              disabled={isBusy}
              onClick={() => setIsDeleting(true)}
            >
              Delete role
            </button>
          )}
          <button
            type="button"
            className="btn btn-sec"
            disabled={isBusy || (!isNew && !isDirty)}
            onClick={() => {
              if (isDirty) setIsDiscarding(true);
              else onCancelNew();
            }}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="btn"
            disabled={isBusy || (isNew ? !draft.name.trim() : !isDirty)}
          >
            {isBusy ? 'Saving…' : isNew ? 'Create' : 'Save'}
          </button>
        </div>
      </header>

      <div>
        <label className="lbl" htmlFor="role-name">
          Role name <span aria-hidden="true">*</span>
        </label>
        <input
          id="role-name"
          required
          maxLength={40}
          readOnly={!canEditDetails}
          value={draft.name}
          onChange={(event) => change({ name: event.target.value })}
          aria-describedby="error-name"
        />
      </div>
      <div>
        <label className="lbl" htmlFor="role-description">
          Description
        </label>
        <textarea
          id="role-description"
          rows={3}
          maxLength={300}
          readOnly={!canEditDetails}
          value={draft.description}
          onChange={(event) => change({ description: event.target.value })}
          aria-describedby="error-description"
        />
      </div>

      <div aria-describedby="error-member_ids">
        <MultiSelectCombobox
          label="Assigned users"
          options={memberOptions}
          selectedIds={draft.memberIds}
          lockedIds={lockedIds}
          onChange={(memberIds) => change({ memberIds })}
          placeholder="Select users…"
          emptyText="Everyone is already in this role."
        />
        {current?.kind === 'USER' && (
          <p className="note">
            Everyone starts in User. To move someone out, assign them to another
            role.
          </p>
        )}
      </div>

      <PermissionGroups
        actions={actions}
        selected={draft.permissions}
        isEditable={canEditPermissions}
        onChange={(permissions) => change({ permissions })}
      />

      <FormFeedback error={error} />

      {isDiscarding && (
        <ConfirmDialog
          title="Discard changes?"
          confirmLabel="Discard changes"
          onConfirm={async () => {
            discard();
            setError(undefined);
            if (isNew) onCancelNew();
          }}
          onClose={() => setIsDiscarding(false)}
        >
          <p>Your changes to this role have not been saved.</p>
        </ConfirmDialog>
      )}
      {isDeleting && current && (
        <ConfirmDialog
          title="Delete role"
          confirmLabel="Delete role"
          successMessage={`The ${current.name} role was deleted.`}
          onConfirm={async () => {
            await deleteRole(current.id);
            onDeleted();
          }}
          onClose={() => setIsDeleting(false)}
        >
          <p>
            {current.name} will be deleted. The {current.assigned_users.length}{' '}
            {current.assigned_users.length === 1 ? 'person' : 'people'} in it
            and any pending invitations move to the User role.
          </p>
        </ConfirmDialog>
      )}
    </form>
  );
}
