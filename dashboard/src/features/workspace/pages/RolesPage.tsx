import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '../../auth/hooks/auth-context';
import { ConfirmDialog } from '../../../components/shared/ConfirmDialog';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { getMembers } from '../api/members.api';
import { RoleForm, type SavedRole } from '../components/RoleForm';
import { NEW_ROLE, RoleList } from '../components/RoleList';
import { SettingsPageLayout } from '../components/SettingsPageLayout';
import { useRoleCatalogue } from '../hooks/useRoleCatalogue';
import { useRoleDetail } from '../hooks/useRoleDetail';
import type { WorkspaceMember } from '../types/collaboration.types';

export function RolesPage({
  permissions,
  footer,
}: {
  permissions: string[];
  footer?: ReactNode;
}) {
  const auth = useAuth();
  const { state, reload } = useRoleCatalogue();
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [membersError, setMembersError] = useState<unknown>();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const loadMembers = useCallback(() => {
    getMembers()
      .then(setMembers)
      .catch((failure: unknown) => setMembersError(failure));
  }, []);
  useEffect(loadMembers, [loadMembers]);

  // Closing the tab with unsaved edits asks first. Links inside the app are not
  // intercepted: the app uses a plain BrowserRouter, which has no navigation blocker.
  useEffect(() => {
    if (!isDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isDirty]);

  const catalogue = state.status === 'ready' ? state.catalogue : null;
  const activeId = selectedId ?? catalogue?.roles[0]?.id ?? null;

  function select(id: string | null) {
    setSelectedId(id);
    setIsDirty(false);
  }
  function requestSelect(id: string) {
    if (id === activeId) return;
    if (isDirty) setPendingId(id);
    else select(id);
  }

  async function handleSaved({ saved, affectedUserIds }: SavedRole) {
    reload();
    loadMembers();
    if (activeId === NEW_ROLE) select(saved.id);
    const session = auth.state.status === 'authenticated' ? auth.state : null;
    const isSelfAffected =
      session !== null &&
      (affectedUserIds.has(session.session.user.id) ||
        saved.id === session.session.workspace?.role_id);
    // Your own role decides what you may see next.
    if (isSelfAffected) await auth.refresh();
  }

  return (
    <SettingsPageLayout
      permissions={permissions}
      description="Roles decide what people can do in this workspace. Each person has one role."
      bodyClassName="settings-roles-body"
    >
      {state.status === 'loading' && (
        <p role="status" className="muted">
          Loading roles…
        </p>
      )}
      {state.status === 'failed' && (
        <div className="panel-state flex flex-col gap-[10px] items-start">
          <FormFeedback error={state.error} />
          <button type="button" className="btn btn-sec" onClick={reload}>
            Retry roles
          </button>
        </div>
      )}
      <FormFeedback error={membersError} />
      {catalogue && activeId && (
        <div className="roles-layout">
          <RoleList
            roles={catalogue.roles}
            selectedId={activeId}
            onSelect={requestSelect}
          />
          <section
            className="card role-details"
            aria-label="Role details"
            tabIndex={0}
          >
            {activeId === NEW_ROLE ? (
              <RoleForm
                key={NEW_ROLE}
                detail={null}
                actions={catalogue.actions}
                members={members}
                onSaved={(result) => void handleSaved(result)}
                onDeleted={() => select(null)}
                onCancelNew={() => select(null)}
                onDirtyChange={setIsDirty}
              />
            ) : (
              <ExistingRole
                key={activeId}
                roleId={activeId}
                actions={catalogue.actions}
                members={members}
                onSaved={(result) => void handleSaved(result)}
                onDeleted={() => {
                  reload();
                  loadMembers();
                  select(null);
                }}
                onDirtyChange={setIsDirty}
              />
            )}
            {footer}
          </section>
        </div>
      )}
      {pendingId && (
        <ConfirmDialog
          title="Discard changes?"
          confirmLabel="Discard changes"
          onConfirm={async () => select(pendingId)}
          onClose={() => setPendingId(null)}
        >
          <p>Your changes to this role have not been saved.</p>
        </ConfirmDialog>
      )}
    </SettingsPageLayout>
  );
}

function ExistingRole({
  roleId,
  actions,
  members,
  onSaved,
  onDeleted,
  onDirtyChange,
}: {
  roleId: string;
  actions: Parameters<typeof RoleForm>[0]['actions'];
  members: WorkspaceMember[];
  onSaved: (result: SavedRole) => void;
  onDeleted: () => void;
  onDirtyChange: (isDirty: boolean) => void;
}) {
  const { state, retry } = useRoleDetail(roleId);
  if (state.status === 'loading')
    return (
      <p role="status" className="muted">
        Loading role…
      </p>
    );
  if (state.status === 'failed')
    return (
      <div className="panel-state flex flex-col gap-[10px] items-start">
        <FormFeedback error={state.error} />
        <button type="button" className="btn btn-sec" onClick={retry}>
          Retry role
        </button>
      </div>
    );
  return (
    <RoleForm
      detail={state.detail}
      actions={actions}
      members={members}
      onSaved={onSaved}
      onDeleted={onDeleted}
      onCancelNew={() => {}}
      onDirtyChange={onDirtyChange}
    />
  );
}
