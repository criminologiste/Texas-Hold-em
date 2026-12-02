export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) { super(message); }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof Blob) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(path, { ...init, headers });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({ error: '网络请求失败' }));
    throw new ApiError(payload.error || '网络请求失败', response.status, payload.code);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export function jsonBody(value: unknown) {
  return JSON.stringify(value);
}

/** Bound short lobby requests without applying a deadline to media uploads. */
export async function apiWithTimeout<T>(path: string, init: RequestInit = {}, timeout = 15000): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const cancel = () => controller.abort();
  if (init.signal?.aborted) cancel();
  else init.signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeout);
  try { return await api<T>(path, { ...init, signal: controller.signal }); }
  catch (error) { if (timedOut) throw new ApiError('网络请求超时，请刷新确认结果后再重试', 408, 'REQUEST_TIMEOUT'); throw error; }
  finally { clearTimeout(timer); init.signal?.removeEventListener('abort', cancel); }
}
