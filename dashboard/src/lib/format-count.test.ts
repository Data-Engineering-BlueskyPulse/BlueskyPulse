import { expect, it } from 'vitest';
import { formatCount } from './format-count';

it('keeps zero distinct from an unavailable count', () => {
  expect(formatCount(0)).toBe('0');
  expect(formatCount(12345)).toBe('12,345');
  expect(formatCount(null)).toBe('Unavailable');
});
