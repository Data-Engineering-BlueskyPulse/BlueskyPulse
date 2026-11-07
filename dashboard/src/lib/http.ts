export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields: Record<string, string> = {},
  ) {
    super(message);
  }
}
let csrf: { token: string; header_name: string } | undefined;
let csrfGeneration = 0;
export function clearCsrf() {
  csrf = undefined;
  csrfGeneration++;
}
async function send<T>(
  path: string,
  options: RequestInit,
  signal?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) controller.abort();
  const timeout = setTimeout(abort, 10000);
  try {
    const response = await fetch(`/api/v1${path}`, {
      ...options,
      credentials: 'same-origin',
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!response.ok) {
      let error: {
        code?: string;
        message?: string;
        field_errors?: Record<string, string>;
      } = {};
      try {
        error = await response.json();
      } catch {
        /* Proxy errors can be non-JSON. */
      }
      throw new ApiError(
        response.status,
        error.code ?? 'SERVICE_UNAVAILABLE',
        error.message ?? 'The service is temporarily unavailable.',
        error.field_errors,
      );
    }
    return response.status === 204 ? (undefined as T) : await response.json();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Unable to connect. Please try again.',
    );
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}
async function getCsrfToken() {
  if (csrf) return csrf;
  const requestGeneration = csrfGeneration;
  const value = await send<{ token: string; header_name: string }>(
    '/auth/csrf',
    {},
  );
  if (!value.token || value.header_name !== 'X-CSRF-TOKEN')
    throw new ApiError(
      0,
      'INVALID_RESPONSE',
      'Invalid session security response.',
    );
  if (requestGeneration === csrfGeneration) csrf = value;
  return value;
}
export async function request<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (method !== 'GET') {
      const value = await getCsrfToken();
      headers[value.header_name] = value.token;
    }
    try {
      return await send<T>(
        path,
        {
          method,
          headers,
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        },
        signal,
      );
    } catch (error) {
      if (
        method !== 'GET' &&
        attempt === 0 &&
        error instanceof ApiError &&
        error.status === 403 &&
        error.code === 'CSRF_INVALID'
      ) {
        clearCsrf();
        continue;
      }
      throw error;
    }
  }
}
