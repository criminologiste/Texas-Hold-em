import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlayerSession } from '../../shared/types';

export type RecorderState = 'idle' | 'prompting' | 'recording' | 'uploading';

export function useVoiceRecorder(
  session: PlayerSession,
  maxSeconds: number,
  onError: (message: string) => void,
) {
  const [state, setState] = useState<RecorderState>('idle');
  const [seconds, setSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef(0);
  const tickerRef = useRef<number | null>(null);
  const autoStopRef = useRef<number | null>(null);
  const starting = useRef(false), active = useRef(true), lifetime = useRef(0);
  const uploadController = useRef<AbortController | null>(null);

  const cleanup = useCallback(() => {
    if (tickerRef.current) window.clearInterval(tickerRef.current);
    if (autoStopRef.current) window.clearTimeout(autoStopRef.current);
    tickerRef.current = null;
    autoStopRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    recorderRef.current = null;
  }, []);

  useEffect(() => {
    active.current = true; starting.current = false; setState('idle'); setSeconds(0);
    return () => {
      active.current = false; lifetime.current++;
      const recorder = recorderRef.current;
      if (recorder) {
        recorder.onstop = null; recorder.ondataavailable = null;
        try { if (recorder.state === 'recording') recorder.stop(); } catch { /* Device may already be closed. */ }
      }
      uploadController.current?.abort(); cleanup();
    };
  }, [cleanup, session.token]);

  const upload = useCallback(async (blob: Blob, duration: number) => {
    if (!active.current) return;
    const generation = lifetime.current, controller = new AbortController(); uploadController.current = controller;
    setState('uploading');
    try {
      const response = await fetch('/api/voice', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${session.token}`,
          'X-Room-Code': session.roomCode,
          'X-Audio-Duration': String(duration),
          'Content-Type': blob.type || 'audio/webm',
        },
        body: blob,
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({ error: '语音发送失败' }));
        throw new Error(result.error || '语音发送失败');
      }
    } catch (error) {
      if (active.current && generation === lifetime.current) onError(error instanceof Error ? error.message : '语音发送失败');
    } finally {
      if (active.current && generation === lifetime.current) { setState('idle'); setSeconds(0); }
      if (uploadController.current === controller) uploadController.current = null;
    }
  }, [onError, session]);

  const stop = useCallback(() => {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  }, []);

  const start = useCallback(async () => {
    if (state !== 'idle' || starting.current || recorderRef.current || !active.current) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      onError('当前浏览器不支持语音录制');
      return;
    }
    starting.current = true; setState('prompting');
    const generation = lifetime.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!active.current || generation !== lifetime.current) { stream.getTracks().forEach((track) => track.stop()); return; }
      streamRef.current = stream;
      const preferred = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']
        .find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, preferred ? { mimeType: preferred } : undefined);
      streamRef.current = stream;
      recorderRef.current = recorder;
      chunksRef.current = [];
      startedAtRef.current = Date.now();
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const duration = Math.max(1, Math.min(maxSeconds, Math.ceil((Date.now() - startedAtRef.current) / 1000)));
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        cleanup();
        if (blob.size < 100) {
          setState('idle');
          onError('录音太短，请重试');
        } else {
          void upload(blob, duration);
        }
      };
      recorder.start(250);
      setState('recording');
      setSeconds(0);
      tickerRef.current = window.setInterval(() => setSeconds(Math.floor((Date.now() - startedAtRef.current) / 1000)), 250);
      autoStopRef.current = window.setTimeout(stop, maxSeconds * 1000);
    } catch (error) {
      if (!active.current || generation !== lifetime.current) return;
      cleanup();
      setState('idle');
      onError(error instanceof DOMException && error.name === 'NotAllowedError' ? '请允许浏览器使用麦克风' : '无法开始录音');
    } finally { if (generation === lifetime.current) starting.current = false; }
  }, [cleanup, maxSeconds, onError, state, stop, upload]);

  return { state, seconds, start, stop };
}
