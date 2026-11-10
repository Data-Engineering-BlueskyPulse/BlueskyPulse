import { actionDescription, actionGroups, actionLabel } from './action-labels';
import type { ActionInfo } from '../types/collaboration.types';

export type PermissionGroup = { title: string; codes: string[] };
export type GroupSummary = {
  title: string;
  codes: string[];
  enabled: number;
  total: number;
  state: 'all' | 'some' | 'none';
};

const byCode = (actions: ActionInfo[]) =>
  new Map(actions.map((action) => [action.code, action]));

/** Switches one action. Enabling a management action also enables the read action it needs; disabling a read action disables the management actions that need it. */
export function toggleAction(
  selected: ReadonlySet<string>,
  actions: ActionInfo[],
  code: string,
  enabled: boolean,
): Set<string> {
  const next = new Set(selected);
  const catalogue = byCode(actions);
  const action = catalogue.get(code);
  if (!action?.assignable) return next;
  if (enabled) {
    next.add(code);
    const read = action.requires ? catalogue.get(action.requires) : undefined;
    if (read?.assignable) next.add(read.code);
  } else {
    next.delete(code);
    for (const dependent of actions)
      if (dependent.requires === code) next.delete(dependent.code);
  }
  return next;
}

export function toggleGroup(
  selected: ReadonlySet<string>,
  actions: ActionInfo[],
  codes: string[],
  enabled: boolean,
): Set<string> {
  return codes.reduce(
    (next, code) => toggleAction(next, actions, code, enabled),
    new Set(selected),
  );
}

export function summariseGroup(
  group: PermissionGroup,
  selected: ReadonlySet<string>,
): GroupSummary {
  const enabled = group.codes.filter((code) => selected.has(code)).length;
  const total = group.codes.length;
  return {
    ...group,
    enabled,
    total,
    state: enabled === 0 ? 'none' : enabled === total ? 'all' : 'some',
  };
}

/** Groups and rows to show for a search; a matching group title shows the whole group. */
export function filterGroups(query: string): PermissionGroup[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return actionGroups;
  return actionGroups
    .map((group) => {
      if (group.title.toLowerCase().includes(needle)) return group;
      const codes = group.codes.filter((code) =>
        `${actionLabel(code)} ${actionDescription(code)}`
          .toLowerCase()
          .includes(needle),
      );
      return { title: group.title, codes };
    })
    .filter((group) => group.codes.length > 0);
}

export const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
  a.size === b.size && [...a].every((code) => b.has(code));
