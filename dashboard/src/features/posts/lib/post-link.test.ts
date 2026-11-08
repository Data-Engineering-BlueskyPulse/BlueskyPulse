import { expect, it } from 'vitest';
import { postLink } from './post-link';
it('builds a fixed-origin Bluesky link only from a validated post URI', () => {
  expect(postLink('at://did:plc:author/app.bsky.feed.post/p1')).toBe(
    'https://bsky.app/profile/did%3Aplc%3Aauthor/post/p1',
  );
  for (const input of [
    'javascript:alert(1)',
    'https://evil.test',
    'at://did:plc:author/app.bsky.feed.post/a%2Fb',
    'at://did:plc:author/app.bsky.feed.post/a?x=1',
  ])
    expect(postLink(input)).toBeNull();
});
