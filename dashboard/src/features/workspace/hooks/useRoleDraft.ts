import { useState } from 'react';
import { sameSet } from '../lib/permission-groups';
import type { RoleDetail } from '../types/collaboration.types';

export type RoleDraft = {
  name: string;
  description: string;
  permissions: Set<string>;
  memberIds: string[];
};

export const draftFromDetail = (detail: RoleDetail | null): RoleDraft => ({
  name: detail?.name ?? '',
  description: detail?.description ?? '',
  permissions: new Set(detail?.permissions ?? []),
  memberIds: detail?.assigned_users.map((user) => user.membership_id) ?? [],
});

const sameIds = (a: string[], b: string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/** Edits stay in the draft until saved; isChanged compares against the last saved role. */
export function useRoleDraft(detail: RoleDetail | null) {
  const [baseline, setBaseline] = useState(() => draftFromDetail(detail));
  const [draft, setDraft] = useState(baseline);
  const isChanged =
    draft.name !== baseline.name ||
    draft.description !== baseline.description ||
    !sameSet(draft.permissions, baseline.permissions) ||
    !sameIds(draft.memberIds, baseline.memberIds);

  function change(changes: Partial<RoleDraft>) {
    setDraft((current) => ({ ...current, ...changes }));
  }
  function discard() {
    setDraft(baseline);
  }
  function markSaved(saved: RoleDetail) {
    const next = draftFromDetail(saved);
    setBaseline(next);
    setDraft(next);
  }
  return { draft, baseline, isChanged, change, discard, markSaved };
}
