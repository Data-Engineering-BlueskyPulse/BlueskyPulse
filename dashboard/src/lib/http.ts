export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields: Record<string, string> = {}) { super(message); }
}
let csrf: { token: string; header_name: string } | undefined;
let generation = 0;
export function clearCsrf() { csrf = undefined; generation++; }
async function send<T>(path: string, options: RequestInit, signal?: AbortSignal): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) controller.abort();
  const timeout = setTimeout(abort, 10000);
  try {
    const response = await fetch(`/api/v1${path}`, { ...options, credentials: 'same-origin', signal: controller.signal, cache: 'no-store' });
    if (!response.ok) {
      let error: { code?: string; message?: string; field_errors?: Record<string, string> } = {};
      try { error = await response.json(); } catch { /* Proxy errors can be non-JSON. */ }
      throw new ApiError(response.status, error.code ?? 'SERVICE_UNAVAILABLE', error.message ?? 'Dịch vụ tạm thời không khả dụng.', error.field_errors);
    }
    return response.status === 204 ? undefined as T : await response.json();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(0, 'NETWORK_ERROR', 'Không thể kết nối. Vui lòng thử lại.');
  } finally { clearTimeout(timeout); signal?.removeEventListener('abort', abort); }
}
async function token() {
  if (csrf) return csrf;
  const current = generation;
  const value = await send<{ token: string; header_name: string }>('/auth/csrf', {});
  if (!value.token || value.header_name !== 'X-CSRF-TOKEN') throw new ApiError(0, 'INVALID_RESPONSE', 'Phản hồi bảo vệ phiên không hợp lệ.');
  if (current === generation) csrf = value;
  return value;
}
export async function request<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (method !== 'GET') { const value = await token(); headers[value.header_name] = value.token; }
    try { return await send<T>(path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, signal); }
    catch (error) {
      if (method !== 'GET' && attempt === 0 && error instanceof ApiError && error.status === 403 && error.code === 'CSRF_INVALID') { clearCsrf(); continue; }
      throw error;
    }
  }
}
