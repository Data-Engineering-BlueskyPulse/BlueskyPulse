import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import App from './App';

const healthy = { status: 'UP', service: 'blueskypulse-backend' };
const response = () => new Response(JSON.stringify(healthy));
const workspace = { id: 'ws', name: 'Demo', description: '', role: 'ADMIN', effective_permissions: ['analytics.read', 'workspace.read', 'workspace.update', 'topics.read'], pipeline: { id: 'pipeline', status: 'pending' } };
function mockFetch(health: typeof fetch) {
  vi.stubGlobal('fetch', (url: string, options: RequestInit) => {
    if (url.endsWith('/auth/me')) return Promise.resolve(new Response(JSON.stringify({ user: { id: 'user', email: 'user@example.com', display_name: 'User' }, workspace })));
    if (url.endsWith('/analytics/meta')) return Promise.resolve(new Response(JSON.stringify({ data: { available: false, capabilities: { br1: false, evidence: false }, defaults: null, fixture_bounds: null }, meta: { source_mode: 'live' } })));
    if (url.endsWith('/workspace')) return Promise.resolve(new Response(JSON.stringify(workspace)));
    return health(url, options);
  });
}
function renderApp(path = '/') {
  return render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
}

describe('foundation shell', () => {
  it('AC-03 renders a deep link and navigation without fake metrics', async () => {
    mockFetch(vi.fn().mockResolvedValue(response()));
    renderApp('/topics');
    expect(await screen.findByRole('heading', { level: 1, name: 'Chủ đề & hashtag' })).toBeVisible();
    expect(screen.getByRole('link', { name: /Chủ đề & hashtag/ })).toHaveAttribute('aria-current', 'page');
    await userEvent.click(screen.getByRole('link', { name: /Watchlist/ }));
    expect(screen.getByRole('heading', { level: 1, name: 'Watchlist' })).toBeVisible();
    expect(screen.getByText('Chưa triển khai')).toBeVisible();
    await screen.findByText('Đã kết nối');
    expect(screen.getByText('Chưa có số liệu phân tích để hiển thị.')).toBeVisible();
  });

  it('AC-03 shows not found and offers a route home', async () => {
    mockFetch(vi.fn().mockResolvedValue(response()));
    renderApp('/missing');
    expect(await screen.findByRole('heading', { level: 1, name: 'Không tìm thấy trang' })).toBeVisible();
    await userEvent.click(screen.getByRole('link', { name: 'Về Tổng quan' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Tổng quan' })).toBeVisible();
    await screen.findByText('Đã kết nối');
  });

  it('AC-04 toggles the mobile navigation and closes it on selection', async () => {
    mockFetch(vi.fn().mockResolvedValue(response()));
    renderApp();
    const toggle = await screen.findByRole('button', { name: 'Mở menu' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(screen.getByRole('link', { name: /Ngôn ngữ/ }));
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await screen.findByText('Đã kết nối');
  });

  it('AC-05 shows loading, failure, then successful manual retry', async () => {
    let rejectFirst!: (reason: Error) => void;
    const fetch = vi.fn()
      .mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectFirst = reject; }))
      .mockResolvedValueOnce(response());
    mockFetch(fetch);
    renderApp();
    expect(await screen.findByText('Đang kết nối')).toBeVisible();
    await act(async () => rejectFirst(new Error('offline')));
    expect(await screen.findByText('Không kết nối')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('Đã kết nối')).toBeVisible();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('AC-05 cancels the in-flight request when unmounted', async () => {
    let requestSignal: AbortSignal | undefined;
    mockFetch(vi.fn((_url: RequestInfo | URL, options?: RequestInit) => {
      requestSignal = options?.signal as AbortSignal;
      return new Promise<Response>((_resolve, reject) => {
        requestSignal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      });
    }));
    const view = renderApp();
    await waitFor(() => expect(requestSignal).toBeDefined());
    view.unmount();
    expect(requestSignal!.aborted).toBe(true);
  });
});
