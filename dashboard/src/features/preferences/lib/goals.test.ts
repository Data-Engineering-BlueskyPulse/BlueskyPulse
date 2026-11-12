import { expect, it } from 'vitest';
import { goalOptions, overviewPanelOrder, shownFirst } from './goals';

it('orders every analysis panel exactly once for each goal', () => {
  for (const goal of goalOptions)
    expect([...overviewPanelOrder(goal.id)].sort()).toEqual([
      'authors',
      'languages',
      'posts',
      'topics',
    ]);
  expect(overviewPanelOrder('general')).toEqual([
    'topics',
    'posts',
    'authors',
    'languages',
  ]);
  expect(shownFirst('research')).toEqual([
    'Languages',
    'Authors',
    'Topic activity',
  ]);
});
