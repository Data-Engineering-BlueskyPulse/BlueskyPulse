import { expect, it } from 'vitest';
import { displayTime } from './display-time';

it('formats source UTC instants in the applied display timezone', () => {
  const instant = '2026-11-01T00:00:00Z';
  expect(displayTime(instant, 'UTC')).toContain('00:00');
  expect(displayTime(instant, 'America/New_York')).toContain('20:00');
  expect(displayTime(instant, 'America/New_York')).toContain('10/31/2026');
});
