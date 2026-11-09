import { expect, it } from 'vitest';
import {
  assertOverviewTopics,
  assertOverviewEnvelope,
} from './overview-context';
import { context, envelope, meta, series } from '../test-fixtures';
it('checks own provider identity and scope while allowing independent panel fixture IDs', () => {
  const window = {
    from: context.from,
    to: context.to,
    timezone: 'UTC',
    bucket: 'hour' as const,
  };
  const response = envelope(series(), meta('br1-demo-v1', window));
  assertOverviewTopics(response, { context, meta: meta() });
  for (const patch of [
    { workspace_id: 'other' },
    { fixture_id: 'other' },
    { source_mode: 'live' as const },
    { window: { ...window, timezone: 'Asia/Ho_Chi_Minh' } },
  ])
    expect(() =>
      assertOverviewEnvelope(
        { ...response, meta: { ...response.meta, ...patch } },
        { context, meta: meta(), bucket: 'hour' },
      ),
    ).toThrow();
  const other = envelope({}, meta('authors-demo-v1', window));
  assertOverviewEnvelope(other, {
    context,
    meta: meta('authors-demo-v1'),
    bucket: 'hour',
  });
});
it('rejects selected-label mismatch and shifted bucket geometry', () => {
  const window = {
    from: context.from,
    to: context.to,
    timezone: 'UTC',
    bucket: 'hour' as const,
  };
  const data = series();
  data.series[0].buckets[0].to = context.to;
  expect(() =>
    assertOverviewTopics(envelope(data, meta('br1-demo-v1', window)), {
      context,
      meta: meta(),
    }),
  ).toThrow();
  expect(() =>
    assertOverviewTopics(
      envelope({ series: [] }, meta('br1-demo-v1', window)),
      { context, meta: meta() },
    ),
  ).toThrow();
});
