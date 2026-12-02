// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useActionVoice } from '../src/hooks/useActionVoice';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });
it('finishes an automatic line before starting the next and drops pending lines when muted', async () => {
  class FakeAudio {
    static instance: FakeAudio;
    src = ''; volume = 1; currentTime = 0;
    onended: (() => void) | null = null; onerror: (() => void) | null = null;
    plays: string[] = []; pauses = 0;
    constructor() { FakeAudio.instance = this; }
    async play() { this.plays.push(this.src); }
    pause() { this.pauses++; }
  }
  vi.stubGlobal('AudioContext', undefined); vi.stubGlobal('Audio', FakeAudio);
  const activity: boolean[] = [];
  const listener = (event: Event) => activity.push((event as CustomEvent<boolean>).detail);
  window.addEventListener('poker:speech-activity', listener);
  const { result, rerender } = renderHook(({ muted }) => useActionVoice(muted), { initialProps: { muted: false } });
  act(() => document.dispatchEvent(new Event('click')));
  await act(async () => { await result.current.announce('fold'); });
  const audio = FakeAudio.instance, pauses = audio.pauses;
  await act(async () => { await result.current.announce('raise'); await result.current.playClip('/sound-clips/french-check.wav'); });
  expect(audio.plays).toHaveLength(1); expect(audio.pauses).toBe(pauses);
  await act(async () => { audio.onended?.(); });
  expect(audio.plays).toHaveLength(2);
  act(() => rerender({ muted: true }));
  expect(audio.onended).toBeNull(); expect(activity.at(-1)).toBe(false);
  act(() => rerender({ muted: false }));
  expect(audio.plays).toHaveLength(2);
  window.removeEventListener('poker:speech-activity', listener);
});
