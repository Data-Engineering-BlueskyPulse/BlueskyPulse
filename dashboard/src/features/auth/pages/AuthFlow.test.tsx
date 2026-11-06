import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import App from '../../../app/App';
import { clearCsrf } from '../../../lib/http';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const user = { id: 'u', email: 'demo@example.com', display_name: 'Demo' };
function renderApp(path = '/') { clearCsrf(); return render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>); }
it('redirects an anonymous visitor to login', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ code: 'UNAUTHENTICATED' }, 401)));
  renderApp('/topics'); expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeVisible();
});
it('shows unavailable with retry instead of falsely logging out', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ code: 'SERVICE_UNAVAILABLE', message: 'Database offline' }, 503)).mockResolvedValueOnce(json({ code: 'UNAUTHENTICATED' }, 401)));
  renderApp(); expect(await screen.findByRole('heading', { name: 'Chưa thể kết nối' })).toBeVisible(); expect(screen.queryByRole('heading', { name: 'Đăng nhập' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Thử lại' })); expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeVisible();
});
it('registration stays anonymous and shows the login notice', async () => {
  const bodies: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, options: RequestInit) => {
    if (url.endsWith('/csrf')) return json({ token: 't', header_name: 'X-CSRF-TOKEN' });
    if (url.endsWith('/register')) { bodies.push(JSON.parse(String(options.body))); return json(user, 201); }
    return json({ code: 'UNAUTHENTICATED' }, 401);
  }));
  renderApp('/register'); await screen.findByRole('heading', { name: 'Tạo tài khoản' });
  await userEvent.type(screen.getByLabelText('Tên hiển thị'), 'Demo'); await userEvent.type(screen.getByLabelText('Email'), 'demo@example.com'); await userEvent.type(screen.getByLabelText('Mật khẩu'), 'Long password 123');
  await userEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' })); expect(await screen.findByText('Đã tạo tài khoản. Anh/chị có thể đăng nhập.')).toBeVisible(); expect(bodies).toEqual([{ email: 'demo@example.com', password: 'Long password 123', display_name: 'Demo' }]);
});
it('requires onboarding for an account without a workspace', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ user, workspace: null }))); renderApp('/topics'); expect(await screen.findByRole('heading', { name: 'Tạo workspace' })).toBeVisible();
});
it('shows User settings as read-only and does not expose edit controls', async () => {
  const workspace = { id: 'w', name: 'Workspace User', description: 'Read only', role: 'USER', effective_permissions: ['workspace.read'], pipeline: { id: 'p', status: 'pending' } };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('/auth/me') ? json({ user, workspace }) : url.endsWith('/workspace') ? json(workspace) : json({ status: 'UP', service: 'blueskypulse-backend' })));
  renderApp('/workspace/settings'); expect(await screen.findByLabelText('Tên workspace')).toHaveAttribute('readonly'); expect(screen.getByRole('textbox', { name: 'Mô tả' })).toHaveValue('Read only'); expect(screen.queryByRole('button', { name: 'Lưu thay đổi' })).not.toBeInTheDocument(); expect(screen.queryByRole('link', { name: /Chủ đề & hashtag/ })).not.toBeInTheDocument();
});
it('logs in, creates and updates a workspace, then logs out', async () => {
  let signedIn = false;
  let workspace: { id: string; name: string; description: string; role: string; effective_permissions: string[]; pipeline: { id: string; status: string } } | null = null;
  vi.stubGlobal('fetch', vi.fn(async (url: string, options: RequestInit) => {
    if (url.endsWith('/csrf')) return json({ token: 't', header_name: 'X-CSRF-TOKEN' });
    if (url.endsWith('/login')) { signedIn = true; return json({ user, workspace }); }
    if (url.endsWith('/logout')) { signedIn = false; return new Response(null, { status: 204 }); }
    if (url.endsWith('/auth/me')) return signedIn ? json({ user, workspace }) : json({ code: 'UNAUTHENTICATED' }, 401);
    if (url.endsWith('/workspace')) {
      const body = options.body ? JSON.parse(String(options.body)) : {};
      if (options.method === 'POST') workspace = { id: 'w', name: body.name, description: '', role: 'ADMIN', effective_permissions: ['analytics.read', 'workspace.read', 'workspace.update'], pipeline: { id: 'p', status: 'pending' } };
      if (options.method === 'PUT') workspace = { ...workspace!, ...body };
      return json(workspace, options.method === 'POST' ? 201 : 200);
    }
    return json({ status: 'UP', service: 'blueskypulse-backend' });
  }));
  renderApp('/login'); await screen.findByRole('heading', { name: 'Đăng nhập' });
  await userEvent.type(screen.getByLabelText('Email'), 'demo@example.com'); await userEvent.type(screen.getByLabelText('Mật khẩu'), 'Long password 123');
  await userEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
  await screen.findByRole('heading', { name: 'Tạo workspace' }); await userEvent.type(screen.getByLabelText('Tên workspace'), 'Research'); await userEvent.click(screen.getByRole('button', { name: 'Tạo workspace' }));
  expect(await screen.findByRole('heading', { name: 'Tổng quan' })).toBeVisible();
  await userEvent.click(screen.getByRole('link', { name: 'Cài đặt workspace' })); const input = await screen.findByLabelText('Tên workspace'); await userEvent.clear(input); await userEvent.type(input, 'Research updated');
  await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' })); expect(await screen.findByDisplayValue('Research updated')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Đăng xuất' })); expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeVisible(); expect(screen.queryByText('Research updated')).not.toBeInTheDocument();
});
it('clears workspace state when a protected mutation returns 401', async () => {
  const workspace = { id: 'w', name: 'Private', description: '', role: 'ADMIN', effective_permissions: ['workspace.read', 'workspace.update'], pipeline: { id: 'p', status: 'pending' } };
  vi.stubGlobal('fetch', vi.fn(async (url: string, options: RequestInit) => {
    if (url.endsWith('/csrf')) return json({ token: 't', header_name: 'X-CSRF-TOKEN' });
    if (options.method === 'PUT') return json({ code: 'UNAUTHENTICATED' }, 401);
    if (url.endsWith('/auth/me')) return json({ user, workspace });
    if (url.endsWith('/workspace')) return json(workspace);
    return json({ status: 'UP', service: 'blueskypulse-backend' });
  }));
  renderApp('/workspace/settings'); await screen.findByLabelText('Tên workspace'); await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' })); expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeVisible(); expect(screen.queryByText('Private')).not.toBeInTheDocument();
});
