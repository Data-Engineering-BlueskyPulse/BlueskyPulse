import { useEffect, useRef, useState } from 'react';
import { actionDescription, actionLabel } from '../lib/action-labels';
import {
  filterGroups,
  summariseGroup,
  toggleAction,
  toggleGroup,
  type PermissionGroup,
} from '../lib/permission-groups';
import type { ActionInfo } from '../types/collaboration.types';

export function PermissionGroups({
  actions,
  selected,
  isEditable,
  onChange,
}: {
  actions: ActionInfo[];
  selected: ReadonlySet<string>;
  // False for Admin: every action is on and cannot be changed.
  isEditable: boolean;
  onChange: (next: Set<string>) => void;
}) {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const groups = filterGroups(query);
  const byCode = new Map(actions.map((action) => [action.code, action]));
  const isSearching = query.trim().length > 0;

  function toggleCollapsed(title: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(title)) next.add(title);
      return next;
    });
  }

  return (
    <section
      className="flex flex-col gap-[12px]"
      aria-labelledby="permissions-title"
    >
      <h2 id="permissions-title" className="role-section-title">
        Permissions
      </h2>
      <div>
        <label className="sr-only" htmlFor="permission-search">
          Search permissions
        </label>
        <input
          id="permission-search"
          type="search"
          autoComplete="off"
          spellCheck={false}
          placeholder="Search permissions…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {groups.length === 0 && (
        <p className="empty">No permissions match “{query.trim()}”.</p>
      )}
      {groups.map((group) => (
        <Group
          key={group.title}
          group={group}
          actions={actions}
          byCode={byCode}
          selected={selected}
          isEditable={isEditable}
          // A search shows every matching row, whatever was collapsed before.
          isOpen={isSearching || !collapsed.has(group.title)}
          onToggleOpen={() => toggleCollapsed(group.title)}
          onChange={onChange}
        />
      ))}
    </section>
  );
}

function Group({
  group,
  actions,
  byCode,
  selected,
  isEditable,
  isOpen,
  onToggleOpen,
  onChange,
}: {
  group: PermissionGroup;
  actions: ActionInfo[];
  byCode: Map<string, ActionInfo>;
  selected: ReadonlySet<string>;
  isEditable: boolean;
  isOpen: boolean;
  onToggleOpen: () => void;
  onChange: (next: Set<string>) => void;
}) {
  const summary = summariseGroup(group, selected);
  const bodyId = `permission-group-${group.title.replace(/\W+/g, '-').toLowerCase()}`;
  const assignable = group.codes.filter((code) => byCode.get(code)?.assignable);
  const isGroupLocked = !isEditable || assignable.length === 0;
  const checkbox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (checkbox.current)
      checkbox.current.indeterminate = summary.state === 'some';
  }, [summary.state]);

  return (
    <div className="permission-group-card">
      <div className="permission-group-header">
        <input
          ref={checkbox}
          type="checkbox"
          className="perm-checkbox"
          aria-label={`All ${group.title} permissions`}
          checked={summary.state === 'all'}
          disabled={isGroupLocked}
          onChange={(event) =>
            onChange(
              toggleGroup(selected, actions, assignable, event.target.checked),
            )
          }
        />
        <button
          type="button"
          className="permission-group-toggle"
          aria-expanded={isOpen}
          aria-controls={bodyId}
          onClick={onToggleOpen}
        >
          <span className="permission-group-name">{group.title}</span>
          <span className="permission-group-count num">
            {summary.enabled} / {summary.total} enabled
          </span>
          <span aria-hidden="true" className="permission-group-chevron" />
        </button>
      </div>
      {/* Rows stay mounted so the height can animate; inert keeps collapsed rows out of reach. */}
      <div id={bodyId} className="permission-rows-wrap" inert={!isOpen}>
        <ul className="permission-rows">
          {group.codes.map((code) => {
            const action = byCode.get(code);
            const isLocked = !isEditable || !action?.assignable;
            return (
              <li key={code}>
                <label className="permission-row-label">
                  <input
                    type="checkbox"
                    className="perm-checkbox"
                    checked={selected.has(code)}
                    disabled={isLocked}
                    onChange={(event) =>
                      onChange(
                        toggleAction(
                          selected,
                          actions,
                          code,
                          event.target.checked,
                        ),
                      )
                    }
                  />
                  <span className="permission-row-text">
                    <span className="permission-row-title">
                      {actionLabel(code)}
                    </span>
                    <span className="note">{actionDescription(code)}</span>
                    <span className="pills">
                      {action && !action.assignable && (
                        <span className="pill">Admin only</span>
                      )}
                      {action && !action.available && (
                        <span className="pill prop">
                          Feature not available yet
                        </span>
                      )}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
