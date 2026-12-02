import { useCallback, useRef, useState } from 'react';

type SoundName = 'turn' | 'message' | 'chips' | 'win';

const frequencies: Record<SoundName, number[]> = {
  turn: [660, 880],
  message: [520],
  chips: [300, 380],
  win: [523, 659, 784],
};

export function useSound() {
  const [muted, setMutedState] = useState(() => localStorage.getItem('poker-muted') === 'true');
  const mutedRef = useRef(muted);

  const setMuted = useCallback((value: boolean) => {
    localStorage.setItem('poker-muted', String(value));
    mutedRef.current = value;
    setMutedState(value);
  }, []);

  const play = useCallback((name: SoundName) => {
    if (mutedRef.current) return;
    try {
      const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const context = new AudioContextClass();
      frequencies[name].forEach((frequency, index) => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const start = context.currentTime + index * 0.1;
        oscillator.type = 'sine';
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.08, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.11);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start(start);
        oscillator.stop(start + 0.12);
      });
      window.setTimeout(() => void context.close(), 700);
    } catch {
      // Audio is best-effort because browsers may block it before the first gesture.
    }
  }, []);

  return { muted, setMuted, play };
}
