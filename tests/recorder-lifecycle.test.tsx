// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useVoiceRecorder } from '../src/hooks/useVoiceRecorder';
const session = { token: 'test-session', roomCode: 'ABCDEF', playerId: 'me', playerName: '测试', role: 'player' as const };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it('releases a microphone permission result received after leaving without recording or uploading', async () => {
  let allow!: (stream: MediaStream) => void;
  const getUserMedia = vi.fn(() => new Promise<MediaStream>((resolve) => { allow = resolve; }));
  const stop = vi.fn(), construct = vi.fn(), upload = vi.fn();
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } }); vi.stubGlobal('MediaRecorder', construct); vi.stubGlobal('fetch', upload);
  const { result, unmount } = renderHook(() => useVoiceRecorder(session, 20, vi.fn()));
  let pending!: Promise<void>;
  act(() => { pending = result.current.start(); void result.current.start(); });
  expect(getUserMedia).toHaveBeenCalledOnce(); unmount();
  await act(async () => { allow({ getTracks: () => [{ stop }] } as unknown as MediaStream); await pending; });
  expect(stop).toHaveBeenCalledOnce(); expect(construct).not.toHaveBeenCalled(); expect(upload).not.toHaveBeenCalled();
});
it('discards unfinished recording on departure but preserves explicit stop-and-send behavior', async () => {
  const trackStop = vi.fn(), upload = vi.fn().mockResolvedValue({ ok: true });
  class Recorder {
    static last: Recorder; static isTypeSupported() { return true; }
    state = 'inactive'; mimeType = 'audio/webm'; onstop: (() => void) | null = null; ondataavailable: ((event: { data: Blob }) => void) | null = null;
    constructor() { Recorder.last = this; }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; this.onstop?.(); }
  }
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: trackStop }] }) } });
  vi.stubGlobal('MediaRecorder', Recorder); vi.stubGlobal('fetch', upload);
  const first = renderHook(() => useVoiceRecorder(session, 20, vi.fn()));
  await act(async () => { await first.result.current.start(); }); first.unmount();
  expect(Recorder.last.state).toBe('inactive'); expect(trackStop).toHaveBeenCalled(); expect(upload).not.toHaveBeenCalled();
  const next = renderHook(() => useVoiceRecorder(session, 20, vi.fn()));
  await act(async () => { await next.result.current.start(); });
  await act(async () => { Recorder.last.ondataavailable?.({ data: new Blob([new Uint8Array(200)]) }); next.result.current.stop(); });
  expect(upload).toHaveBeenCalledOnce(); expect(next.result.current.state).toBe('idle');
});
