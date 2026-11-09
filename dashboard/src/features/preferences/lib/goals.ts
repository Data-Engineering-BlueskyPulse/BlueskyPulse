import type { ViewingPreferences } from '../types/preferences.types';

export type ViewingGoal = ViewingPreferences['goal'];
export type OverviewPanelId = 'topics' | 'posts' | 'authors' | 'languages';

export const overviewPanelTitles: Record<OverviewPanelId, string> = {
  topics: 'Topic activity',
  posts: 'Top posts',
  authors: 'Authors',
  languages: 'Languages',
};

type GoalOption = {
  id: ViewingGoal;
  label: string;
  description: string;
  mark: string;
  panelOrder: OverviewPanelId[];
};

// One source for the setup cards, the review step and Overview panel order.
export const goalOptions: GoalOption[] = [
  {
    id: 'general',
    label: 'General exploration',
    description: 'Follow a few topics broadly and see where activity changes.',
    mark: '◈',
    panelOrder: ['topics', 'posts', 'authors', 'languages'],
  },
  {
    id: 'content_community',
    label: 'Content and community',
    description:
      'Find posts worth reading and the authors receiving engagement.',
    mark: '☆',
    panelOrder: ['posts', 'topics', 'authors', 'languages'],
  },
  {
    id: 'research',
    label: 'Research',
    description: 'Compare language groups and authors within a topic.',
    mark: '⊕',
    panelOrder: ['languages', 'authors', 'topics', 'posts'],
  },
];

export function goalOption(goal: ViewingGoal) {
  return goalOptions.find((option) => option.id === goal) ?? goalOptions[0];
}

export function overviewPanelOrder(goal: ViewingGoal) {
  return goalOption(goal).panelOrder;
}

export function shownFirst(goal: ViewingGoal, count = 3) {
  return overviewPanelOrder(goal)
    .slice(0, count)
    .map((id) => overviewPanelTitles[id]);
}
