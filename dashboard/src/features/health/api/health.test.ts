import { afterEach, describe, expect, it, vi } from 'vitest';
import { getHealth } from './health';

const healthy = { status: 'UP', service: 'blueskypulse-backend' };
afterEach(() => vi.useRealTimers());

describe('AC-05 health client', () => {
  it('AC-02 accepts the agreed public health response', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify(healthy)));
    vi.stubGlobal('fetch', fetch);
    await expect(getHealth()).resolves.toEqual(healthy);
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/health',
      expect.objectContaining({ cache: 'no-store' }),
    );
  });

  it('rejects non-2xx responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('unavailable', { status: 503 })),
    );
    await expect(getHealth()).rejects.toThrow('Health request failed');
  });

  it.each([
    'not-json',
    'null',
    '{}',
    '{"status":"DOWN","service":"blueskypulse-backend"}',
    '{"status":"UP","service":"different-service"}',
  ])('rejects malformed or unexpected response: %s', async (body) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body)));
    await expect(getHealth()).rejects.toThrow();
  });

  function pendingFetch() {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, options: RequestInit) =>
          new Promise((_resolve, reject) => {
            const signal = options.signal!;
            if (signal.aborted)
              reject(new DOMException('Aborted', 'AbortError'));
            else
              signal.addEventListener(
                'abort',
                () => reject(new DOMException('Aborted', 'AbortError')),
                { once: true },
              );
          }),
      ),
    );
  }

  it('aborts after five seconds', async () => {
    vi.useFakeTimers();
    pendingFetch();
    const rejection = expect(getHealth()).rejects.toMatchObject({
      name: 'AbortError',
    });
    await vi.advanceTimersByTimeAsync(5_000);
    await rejection;
  });

  it('propagates caller cancellation', async () => {
    pendingFetch();
    const controller = new AbortController();
    const rejection = expect(
      getHealth(controller.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    await rejection;
  });

  it('respects an already aborted caller signal', async () => {
    pendingFetch();
    const controller = new AbortController();
    controller.abort();
    await expect(getHealth(controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
  });
});
