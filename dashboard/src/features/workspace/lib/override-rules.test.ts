import { expect, it } from 'vitest';
import { matrixFor } from '../testing/fake-collaboration-api';
import {
  customisedCodes,
  draftFromActions,
  resetDraft,
  setOverride,
} from './override-rules';

const { actions } = matrixFor('USER');
const start = draftFromActions(actions);

it('only drafts actions that a User override can change', () => {
  expect(Object.keys(start)).toHaveLength(10);
  expect(start).not.toHaveProperty('members.invite');
  expect(start).not.toHaveProperty('permissions.manage');
});

it('allowing manage also allows its read action', () => {
  const next = setOverride(
    actions,
    setOverride(actions, start, 'topics.read', 'DENY'),
    'topics.manage',
    'ALLOW',
  );
  expect(next['topics.read']).toBe('ALLOW');
  expect(next['topics.manage']).toBe('ALLOW');
});

it('denying a read action also denies the manage action that needs it', () => {
  const allowed = setOverride(actions, start, 'workspace.update', 'ALLOW');
  const next = setOverride(actions, allowed, 'workspace.read', 'DENY');
  expect(next['workspace.update']).toBe('DENY');
});

it('reset returns every action to inherit', () => {
  const changed = setOverride(actions, start, 'evidence.read', 'DENY');
  expect(customisedCodes(changed)).toEqual(['evidence.read']);
  expect(customisedCodes(resetDraft(changed))).toEqual([]);
});
