import { expect, it } from 'vitest';
import {
  filterGroups,
  summariseGroup,
  toggleAction,
  toggleGroup,
} from './permission-groups';
import type { ActionInfo } from '../types/collaboration.types';

const action = (
  code: string,
  requires: string | null = null,
  assignable = true,
): ActionInfo => ({ code, assignable, requires, available: true });
const actions = [
  action('workspace.read'),
  action('workspace.update', 'workspace.read'),
  action('topics.read'),
  action('topics.manage', 'topics.read'),
  action('members.invite', 'members.read', false),
];

it('enabling a management action also enables its read action', () => {
  const next = toggleAction(new Set(), actions, 'topics.manage', true);
  expect([...next].sort()).toEqual(['topics.manage', 'topics.read']);
});

it('disabling a read action also disables the management action that needs it', () => {
  const next = toggleAction(
    new Set(['topics.read', 'topics.manage', 'workspace.read']),
    actions,
    'topics.read',
    false,
  );
  expect([...next]).toEqual(['workspace.read']);
});

it('never changes actions only the Admin role may hold', () => {
  const next = toggleAction(new Set(), actions, 'members.invite', true);
  expect(next.size).toBe(0);
});

it('toggling a group applies the same coupling to every action in it', () => {
  const all = toggleGroup(
    new Set(),
    actions,
    ['workspace.read', 'workspace.update'],
    true,
  );
  expect([...all].sort()).toEqual(['workspace.read', 'workspace.update']);
  expect(
    toggleGroup(all, actions, ['workspace.read', 'workspace.update'], false)
      .size,
  ).toBe(0);
});

it('summarises a group as all, some or none enabled', () => {
  const group = { title: 'Topics', codes: ['topics.read', 'topics.manage'] };
  expect(summariseGroup(group, new Set()).state).toBe('none');
  expect(summariseGroup(group, new Set(['topics.read']))).toMatchObject({
    state: 'some',
    enabled: 1,
    total: 2,
  });
  expect(
    summariseGroup(group, new Set(['topics.read', 'topics.manage'])).state,
  ).toBe('all');
});

it('filters by label, description or group name and drops empty groups', () => {
  expect(filterGroups('').length).toBe(6);
  const evidence = filterGroups('posts behind');
  expect(evidence).toHaveLength(1);
  expect(evidence[0].codes).toEqual(['evidence.read']);
  expect(filterGroups('hashtags')[0].codes).toHaveLength(2);
  expect(filterGroups('zzz-no-match')).toEqual([]);
});
