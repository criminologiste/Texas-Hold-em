import { afterEach, expect, it, vi } from 'vitest';
import { apiWithTimeout } from '../src/lib/api.js';
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
it('ends a stalled lobby request with explicit confirmation guidance, without retrying it', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn((_url: unknown, init: RequestInit) => new Promise((_, reject) => { init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))); }));
  vi.stubGlobal('fetch', fetch);
  const result = apiWithTimeout('/api/rooms', { method: 'POST', body: '{}' }, 100);
  const check = expect(result).rejects.toMatchObject({ code: 'REQUEST_TIMEOUT', status: 408 });
  await vi.advanceTimersByTimeAsync(100); await check;
  expect(fetch).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0);
});
it('preserves external cancellation rather than reporting a timeout', async () => {
  vi.useFakeTimers(); const controller = new AbortController();
  vi.stubGlobal('fetch', vi.fn((_url: unknown, init: RequestInit) => new Promise((_, reject) => { init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))); })));
  const result = apiWithTimeout('/api/rooms', { signal: controller.signal });
  const check = expect(result).rejects.toMatchObject({ name: 'AbortError' });
  controller.abort(); await check; expect(vi.getTimerCount()).toBe(0);
});
