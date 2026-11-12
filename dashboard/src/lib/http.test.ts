import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCsrf, request } from './http';
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
beforeEach(clearCsrf);
describe('CSRF and API errors', () => {
  it('refreshes a rejected CSRF token once and sends the replacement', async () => {
    const headers: string[] = [];
    let tokens = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, options: RequestInit) => {
        if (url.endsWith('/csrf'))
          return json({
            token: `token-${++tokens}`,
            header_name: 'X-CSRF-TOKEN',
          });
        const token = (options.headers as Record<string, string>)[
          'X-CSRF-TOKEN'
        ];
        headers.push(token);
        return token === 'token-1'
          ? json({ code: 'CSRF_INVALID', message: 'expired' }, 403)
          : json({ name: 'Updated' });
      }),
    );
    expect(await request('/workspace', 'PUT', { name: 'Updated' })).toEqual({
      name: 'Updated',
    });
    expect(headers).toEqual(['token-1', 'token-2']);
  });
  it('never retries forbidden writes or hides field errors', async () => {
    let writes = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith('/csrf')
          ? json({ token: 't', header_name: 'X-CSRF-TOKEN' })
          : (writes++,
            json(
              {
                code: 'FORBIDDEN',
                message: 'Denied',
                field_errors: { name: 'Invalid' },
              },
              403,
            )),
      ),
    );
    await expect(request('/workspace', 'PUT', {})).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
      fields: { name: 'Invalid' },
    });
    expect(writes).toBe(1);
  });
  it('stops after the second CSRF denial', async () => {
    let writes = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith('/csrf')
          ? json({ token: 't', header_name: 'X-CSRF-TOKEN' })
          : (writes++, json({ code: 'CSRF_INVALID' }, 403)),
      ),
    );
    await expect(request('/workspace', 'POST', {})).rejects.toMatchObject({
      code: 'CSRF_INVALID',
    });
    expect(writes).toBe(2);
  });
  it('reports proxy failures and network failures without treating them as 401', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response('Bad gateway', { status: 502 }))
        .mockRejectedValueOnce(new Error('offline')),
    );
    await expect(request('/auth/me')).rejects.toMatchObject({
      status: 502,
      message: 'The service is temporarily unavailable.',
    });
    await expect(request('/auth/me')).rejects.toMatchObject({
      status: 0,
      message: 'Unable to connect. Please try again.',
    });
  });
});
it('cancels the underlying GET when its caller aborts', async () => {
  const caller = new AbortController();
  let requestSignal: AbortSignal | undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn((_url: string, options: RequestInit) => {
      requestSignal = options.signal as AbortSignal;
      return new Promise<Response>((_resolve, reject) =>
        requestSignal!.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError')),
        ),
      );
    }),
  );
  const result = request('/analytics/meta', 'GET', undefined, caller.signal);
  caller.abort();
  await expect(result).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
  expect(requestSignal!.aborted).toBe(true);
});
