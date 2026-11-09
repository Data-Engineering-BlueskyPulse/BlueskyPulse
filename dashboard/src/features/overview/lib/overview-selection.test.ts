import { expect, it } from 'vitest';
import {
  parseOverviewSelection,
  serializeOverviewSelection,
  selectOverviewLanguages,
  resolveOverviewWindow,
} from './overview-selection';
import { defaultPreferences } from '../../preferences/lib/preferences-storage';
const options = {
  labels: [
    { id: 'tech', name: 'Technology' },
    { id: 'news', name: 'News' },
  ],
  defaults: {
    kind: 'topic' as const,
    labels: ['tech'],
    from: '2026-11-01T00:00:00Z',
    to: '2026-11-02T00:00:00Z',
    bucket: 'hour' as const,
    timezone: 'Asia/Ho_Chi_Minh',
    top_n: 10,
  },
};
it('initializes supported preferences, reports removed selections and roundtrips applied URLs', () => {
  const result = parseOverviewSelection(
    new URLSearchParams(),
    {
      ...defaultPreferences(),
      selected_analytics_topic_ids: ['missing', 'news'],
    },
    options,
    new Date(),
  );
  expect(result.selection.topics).toEqual(['news']);
  expect(result.selection.activeTopic).toBe('news');
  expect(result.notices.length).toBeGreaterThan(0);
  expect(
    parseOverviewSelection(
      serializeOverviewSelection(result.selection),
      defaultPreferences(),
      options,
      new Date(),
    ).selection,
  ).toEqual(result.selection);
});
it('rejects explicit unknown, duplicate, partial time and unsupported query fields', () => {
  for (const text of [
    'topics=missing',
    'topics=tech&topics=tech',
    'topics=tech&active_topic=news',
    'range=custom',
    'from=2026-11-01T00:00:00Z',
    'range=last24h&from=x',
    'timezone=No/Zone',
    'source=fixture',
    'topics=tech&range=custom&from=2026-11-01T00:00:01Z&to=2026-11-02T00:00:00Z',
  ])
    expect(() =>
      parseOverviewSelection(
        new URLSearchParams(text),
        defaultPreferences(),
        options,
        new Date(),
      ),
    ).toThrow();
});
it('reserves unknown without expanding an unknown-only saved selection', () => {
  const catalogue = ['en', 'vi', 'fr', 'de', 'es', 'unknown'].map((code) => ({
    code,
    name: code,
  }));
  expect(
    selectOverviewLanguages(['unknown'], catalogue, ['en', 'vi']).langs,
  ).toEqual(['unknown']);
  const selection = selectOverviewLanguages(
    ['en', 'vi', 'fr', 'de', 'es'],
    catalogue,
    ['en'],
  );
  expect(selection.langs).toEqual(['en', 'vi', 'fr', 'de', 'unknown']);
  expect(selection.notice).toBeTruthy();
  expect(selectOverviewLanguages(['missing'], catalogue, ['en']).langs).toEqual(
    ['en', 'unknown'],
  );
});
it('resolves one current window at minute precision without accepting invalid custom windows', () => {
  expect(
    resolveOverviewWindow('last24h', '', '', new Date('2026-11-09T01:23:45Z')),
  ).toEqual({
    from: '2026-11-08T01:23:00.000Z',
    to: '2026-11-09T01:23:00.000Z',
  });
  for (const to of ['2026-11-01T00:00:00Z', '2026-11-09T00:00:00Z'])
    expect(() =>
      resolveOverviewWindow('custom', '2026-11-01T00:00:00Z', to, new Date()),
    ).toThrow();
});
