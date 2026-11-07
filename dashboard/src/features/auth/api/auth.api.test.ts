import { expect, it, vi } from 'vitest';
import { clearCsrf } from '../../../lib/http';
import { login, logout } from './auth.api';
it('uses a fresh CSRF token after login before logging out', async () => {
  clearCsrf();
  let tokens = 0;
  const sent: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options: RequestInit) => {
      if (url.endsWith('/csrf'))
        return new Response(
          JSON.stringify({
            token: `t${++tokens}`,
            header_name: 'X-CSRF-TOKEN',
          }),
        );
      sent.push((options.headers as Record<string, string>)['X-CSRF-TOKEN']);
      return url.endsWith('/logout')
        ? new Response(null, { status: 204 })
        : new Response(JSON.stringify({ user: { id: 'u' }, workspace: null }));
    }),
  );
  await login({ email: 'demo@example.com', password: 'Long password 123' });
  await logout();
  expect(sent).toEqual(['t1', 't2']);
});
