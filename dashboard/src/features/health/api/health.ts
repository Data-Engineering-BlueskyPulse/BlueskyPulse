export type HealthResponse = { status: 'UP'; service: 'blueskypulse-backend' };

export async function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(() => controller.abort(), 5_000);

  try {
    const response = await fetch('/api/v1/health', {
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!response.ok) throw new Error('Health request failed');
    const data: unknown = await response.json();
    if (
      typeof data !== 'object' ||
      data === null ||
      !('status' in data) ||
      data.status !== 'UP' ||
      !('service' in data) ||
      data.service !== 'blueskypulse-backend'
    ) {
      throw new Error('Invalid health response');
    }
    return { status: 'UP', service: 'blueskypulse-backend' };
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}
