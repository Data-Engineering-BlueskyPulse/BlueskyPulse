import type { ActionState, OverrideState } from '../types/collaboration.types';

export type OverrideDraft = Record<string, OverrideState>;

export const draftFromActions = (actions: ActionState[]): OverrideDraft =>
  Object.fromEntries(
    actions.filter((a) => a.overridable).map((a) => [a.code, a.override]),
  );

export const isActionAllowed = (
  action: ActionState,
  override: OverrideState | undefined,
) => override === 'ALLOW' || (override === 'INHERIT' && action.role_default);

/** Sets one action and keeps manage/read pairs consistent, as the backend requires. */
export function setOverride(
  actions: ActionState[],
  draft: OverrideDraft,
  code: string,
  value: OverrideState,
): OverrideDraft {
  const next = { ...draft, [code]: value };
  const byCode = new Map(actions.map((a) => [a.code, a]));
  const changed = byCode.get(code);
  if (!changed) return next;
  const read = changed.requires ? byCode.get(changed.requires) : undefined;
  if (
    read?.overridable &&
    isActionAllowed(changed, next[changed.code]) &&
    !isActionAllowed(read, next[read.code])
  )
    next[read.code] = 'ALLOW';
  for (const dependent of actions)
    if (
      dependent.requires === code &&
      dependent.overridable &&
      isActionAllowed(dependent, next[dependent.code]) &&
      !isActionAllowed(changed, next[changed.code])
    )
      next[dependent.code] = 'DENY';
  return next;
}

export const customisedCodes = (draft: OverrideDraft) =>
  Object.entries(draft)
    .filter(([, value]) => value !== 'INHERIT')
    .map(([code]) => code);

export const resetDraft = (draft: OverrideDraft): OverrideDraft =>
  Object.fromEntries(Object.keys(draft).map((code) => [code, 'INHERIT']));
