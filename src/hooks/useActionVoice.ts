import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameActionNotice } from '../../shared/types';

import { actionVoicePack, actionVoiceStyle, type ActionVoiceStyle, type VoiceAction } from '../lib/action-voices';
const files = import.meta.glob<string>(['../assets/action-originals/*.wav', '!../assets/action-originals/tone-*.wav'], { eager: true, query: '?url', import: 'default' });
const key = 'poker-action-voice';
function readSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    return { enabled: saved.enabled !== false, style: actionVoiceStyle(saved.style), volume: typeof saved.volume === 'number' && saved.volume >= 0 && saved.volume <= 1 ? saved.volume : .65 };
  } catch { return { enabled: true, style: actionVoiceStyle(null), volume: .65 }; }
}

export function useActionVoice(muted: boolean) {
  const [settings, setSettings] = useState(readSettings);
  const state = useRef({ ...settings, muted }); state.current = { ...settings, muted };
  const context = useRef<AudioContext | null>(null);
  const playing = useRef<AudioBufferSourceNode | null>(null);
  const fallbackAudio = useRef<HTMLAudioElement | null>(null);
  const buffers = useRef(new Map<string, Promise<AudioBuffer>>());
  const generation = useRef(0);
  const busy = useRef(false);
  const queue = useRef<Array<{ url: string; action: boolean; at: number }>>([]);
  const next = useRef<(url: string, preview: boolean, action: boolean) => Promise<boolean>>(() => Promise.resolve(false));
  const activity = useCallback((active: boolean) => window.dispatchEvent(new CustomEvent('poker:speech-activity', { detail: active })), []);
  const stopCurrent = useCallback(() => { generation.current++; busy.current = false; try { playing.current?.stop(); } catch { /* Already ended. */ } playing.current = null; if (fallbackAudio.current) { fallbackAudio.current.onended = null; fallbackAudio.current.onerror = null; fallbackAudio.current.pause(); fallbackAudio.current.currentTime = 0; } }, []);
  const stop = useCallback(() => { queue.current = []; stopCurrent(); activity(false); }, [stopCurrent, activity]);
  const finish = useCallback(() => {
    busy.current = false;
    let job = queue.current.shift();
    while (job?.action && performance.now() - job.at > 8000) job = queue.current.shift();
    if (job) void next.current(job.url, false, job.action);
    else activity(false);
  }, [activity]);
  const unlock = useCallback(() => {
    try {
      const AudioEngine = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioEngine) { fallbackAudio.current ??= new Audio(); return; }
      context.current ??= new AudioEngine();
      if (context.current.state === 'suspended') void context.current.resume().catch(() => undefined);
    } catch { /* The UI reports unavailable audio when the user requests a preview. */ }
  }, []);
  useEffect(() => {
    document.addEventListener('pointerdown', unlock); document.addEventListener('click', unlock); document.addEventListener('keydown', unlock);
    return () => { document.removeEventListener('pointerdown', unlock); document.removeEventListener('click', unlock); document.removeEventListener('keydown', unlock); stop(); void context.current?.close(); context.current = null; if (fallbackAudio.current) fallbackAudio.current.src = ''; fallbackAudio.current = null; buffers.current.clear(); };
  }, [unlock, stop]);
  useEffect(() => { localStorage.setItem(key, JSON.stringify(settings)); stop(); }, [settings, muted, stop]);
  const playSound = useCallback(async (url: string | undefined, preview: boolean, action: boolean) => {
    const current = state.current;
    if (!url || current.muted || (action && !current.enabled && !preview) || document.hidden) return false;
    if (!preview && busy.current) {
      if (queue.current.length >= 3) {
        const index = queue.current.findIndex((job) => job.action);
        if (index < 0) return false;
        queue.current.splice(index, 1);
      }
      queue.current.push({ url, action, at: performance.now() });
      return true;
    }
    if (preview) unlock();
    const engine = context.current;
    if (preview && engine?.state === 'suspended') { try { await engine.resume(); } catch { return false; } }
    if (preview) queue.current = [];
    stopCurrent(); busy.current = true; const version = generation.current;
    try {
      if (!engine) {
        const audio = fallbackAudio.current;
        if (!audio) { finish(); return false; }
        audio.src = url; audio.volume = current.volume;
        audio.onended = () => { if (generation.current === version) finish(); };
        audio.onerror = () => { if (generation.current === version) finish(); };
        await audio.play();
        if (generation.current === version) activity(true);
        return generation.current === version && !state.current.muted;
      }
      if (engine.state !== 'running') { finish(); return false; }
      if (!buffers.current.has(url)) buffers.current.set(url, fetch(url).then((response) => { if (!response.ok) throw new Error('Audio unavailable'); return response.arrayBuffer(); }).then((bytes) => engine.decodeAudioData(bytes)).catch((error) => { buffers.current.delete(url); throw error; }));
      const buffer = await buffers.current.get(url)!;
      if (generation.current !== version || state.current.muted || document.hidden || engine.state !== 'running') return false;
      const source = engine.createBufferSource(), gain = engine.createGain();
      source.buffer = buffer; gain.gain.value = current.volume;
      source.connect(gain).connect(engine.destination); playing.current = source;
      source.onended = () => { source.disconnect(); gain.disconnect(); if (playing.current === source) playing.current = null; if (generation.current === version) finish(); };
      source.start(); activity(true); return true;
    } catch { if (generation.current === version) finish(); return false; }
  }, [stopCurrent, unlock, finish, activity]);
  next.current = playSound;
  const speak = useCallback((action: GameActionNotice['action'] | 'preview', preview = false) => {
    const pack = actionVoicePack(state.current.style), clip = action === 'preview' ? pack.preview : pack.clips[action];
    return playSound(files[`../assets/action-originals/${clip}.wav`], preview || action === 'preview', true);
  }, [playSound]);
  const playClip = useCallback((url: string, preview = false) => /^\/sound-(?:clips|uploads)\/[a-zA-Z0-9_-]+\.wav$/.test(url) ? playSound(url, preview, false) : Promise.resolve(false), [playSound]);
  useEffect(() => { const hide = () => { if (document.hidden) stop(); }; document.addEventListener('visibilitychange', hide); return () => document.removeEventListener('visibilitychange', hide); }, [stop]);
  return { ...settings, setEnabled: (enabled: boolean) => setSettings((current) => ({ ...current, enabled })), setStyle: (style: ActionVoiceStyle) => setSettings((current) => ({ ...current, style: actionVoiceStyle(style) })), setVolume: (volume: number) => setSettings((current) => ({ ...current, volume })), announce: speak, preview: (action?: VoiceAction) => speak(action ?? 'preview', true), playClip, stop };
}
export type ActionVoiceControls = ReturnType<typeof useActionVoice>;
