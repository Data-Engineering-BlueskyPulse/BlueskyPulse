import { expect, it } from 'vitest';
import { parseActivityScope, scopeParameters } from './activity-hours-route';
const catalogue = {
  topics: [{ id: 'tech', name: 'Technology' }],
  languages: [{ id: 'en', name: 'English' }],
  hashtags: [{ id: 'ai', name: '#ai' }],
};
it('validates explicit scope and preserves URL precedence over selected topic preferences', () => {
  expect(
    parseActivityScope(new URLSearchParams(), catalogue, ['tech']),
  ).toEqual({ kind: 'topic', value: 'tech' });
  expect(
    parseActivityScope(new URLSearchParams('kind=all'), catalogue, ['tech']),
  ).toEqual({ kind: 'all', value: null });
  for (const text of [
    'kind=',
    'value=tech',
    'kind=topic&value=missing',
    'kind=all&value=',
    'kind=all&kind=all',
    'kind=all&source=fixture',
  ])
    expect(() =>
      parseActivityScope(new URLSearchParams(text), catalogue, []),
    ).toThrow();
  expect(scopeParameters({ kind: 'hashtag', value: 'ai' }).toString()).toBe(
    'kind=hashtag&value=ai',
  );
});
