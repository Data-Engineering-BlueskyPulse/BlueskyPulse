import { expect, it } from 'vitest';
import type { TopicActivityQuery } from '../types/topic-activity.types';
import { applyViewingPreferences } from './viewing-preferences';
import { defaultPreferences } from '../../preferences/lib/preferences-storage';

it('applies only valid catalogue topics and timezone without changing UTC window', () => {
  const query: TopicActivityQuery = {
    kind: 'topic',
    labels: ['tech'],
    from: '2026-11-01T00:00:00Z',
    to: '2026-11-02T00:00:00Z',
    bucket: 'hour',
    timezone: 'UTC',
    top_n: 10,
  };
  const preferences = {
    ...defaultPreferences(),
    selected_analytics_topic_ids: ['news', 'removed'],
    preferred_languages: ['vi'],
  };
  expect(
    applyViewingPreferences(query, [{ id: 'news', name: 'News' }], preferences),
  ).toEqual({ ...query, labels: ['news'], timezone: 'Asia/Ho_Chi_Minh' });
  expect(applyViewingPreferences(query, [], preferences).labels).toEqual([
    'tech',
  ]);
});
