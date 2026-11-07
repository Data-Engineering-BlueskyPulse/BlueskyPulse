import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  AuthContext,
  type AuthContextValue,
} from '../../auth/hooks/auth-context';
import { Br1Page } from './Br1Page';
import { Br1Summary } from '../components/Br1Summary';
const action = async () => {};
const auth: AuthContextValue = {
  state: { status: 'anonymous' },
  refresh: action,
  login: action,
  logout: action,
  register: action,
  create: action,
  update: action,
};
it('live unavailable does not render fake zero statistics', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            available: false,
            capabilities: { br1: false, evidence: false },
            defaults: null,
          },
          meta: { source_mode: 'live' },
        }),
      ),
    ),
  );
  render(
    <AuthContext.Provider value={auth}>
      <Br1Page />
    </AuthContext.Provider>,
  );
  expect(
    await screen.findByRole('heading', { name: 'No data source connected' }),
  ).toBeVisible();
  expect(screen.queryByText('Demo data')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'View data table' }),
  ).not.toBeInTheDocument();
});
it('represents not-tracked as a gap and a tracked empty label as zero', () => {
  render(
    <Br1Summary
      series={[
        {
          label_id: 'gap',
          name: 'Gap',
          total: null,
          status: 'not_tracked',
          buckets: [],
        },
        {
          label_id: 'quiet',
          name: 'Quiet',
          total: 0,
          status: 'complete',
          buckets: [],
        },
      ]}
    />,
  );
  expect(screen.getByText('—')).toBeVisible();
  expect(screen.getByText('0')).toBeVisible();
  expect(screen.getByText('Not tracked')).toBeVisible();
});
it('rejects a browser-unsupported timezone without crashing the chart', async () => {
  const { default: userEvent } = await import('@testing-library/user-event');
  const q = {
    kind: 'topic',
    labels: ['tech'],
    from: '2026-11-01T00:00:00Z',
    to: '2026-11-02T00:00:00Z',
    bucket: 'hour',
    timezone: 'UTC',
    top_n: 10,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const meta = { source_mode: 'fixture', last_updated_at: q.to };
      const data = url.includes('/meta')
        ? {
            available: true,
            capabilities: { br1: true, evidence: false },
            defaults: q,
            fixture_bounds: { from: q.from, to: q.to },
          }
        : url.includes('/labels')
          ? { labels: [{ id: 'tech', name: 'Technology' }] }
          : url.includes('/series')
            ? {
                series: [
                  {
                    label_id: 'tech',
                    name: 'Technology',
                    total: 1,
                    status: 'complete',
                    buckets: [
                      {
                        from: q.from,
                        to: q.to,
                        count: 1,
                        status: 'complete',
                        clipped: false,
                      },
                    ],
                  },
                ],
              }
            : { items: [] };
      return new Response(JSON.stringify({ data, meta }));
    }),
  );
  render(
    <AuthContext.Provider value={auth}>
      <Br1Page />
    </AuthContext.Provider>,
  );
  await screen.findByRole('button', { name: 'View data table' });
  const timezone = screen.getByLabelText('Display timezone');
  await userEvent.clear(timezone);
  await userEvent.type(timezone, 'UTC+07:00');
  await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'This timezone is not supported by your browser.',
  );
  expect(
    screen.getByRole('heading', { name: 'Topics & hashtags' }),
  ).toBeVisible();
});
