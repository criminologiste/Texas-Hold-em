import { useEffect, useState } from 'react';
import { equityKey, type EquityInput, type EquityResult } from '../lib/holdem-equity.js';

export function useEquityEstimate(input: EquityInput | null, enabled: boolean) {
  const [visible, setVisible] = useState(() => !document.hidden);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ key: string; result?: EquityResult; error?: string } | null>(null);
  const key = input ? equityKey(input) : null;
  useEffect(() => {
    const visibility = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', visibility);
    return () => document.removeEventListener('visibilitychange', visibility);
  }, []);
  useEffect(() => {
    if (!input || !key || !enabled || !visible) return;
    let active = true;
    let worker: Worker | undefined;
    let timeout: number | undefined;
    setState(null);
    const fail = () => { if (!active) return; active = false; window.clearTimeout(timeout); setState({ key, error: '暂时无法估算' }); worker?.terminate(); };
    try {
      worker = new Worker(new URL('../lib/equity.worker.ts', import.meta.url), { type: 'module' });
      timeout = window.setTimeout(fail, 12_000);
      worker.onmessage = (event: MessageEvent<{ key: string; result?: EquityResult; error?: string }>) => {
        if (!active || event.data.key !== key) return;
        window.clearTimeout(timeout);
        active = false;
        setState({ key, result: event.data.result, error: event.data.error });
        worker?.terminate();
      };
      worker.onerror = fail;
      // The worker receives only these explicitly allowed fields.
      worker.postMessage({ key, input: { holeCards: [...input.holeCards], community: [...input.community], opponents: input.opponents } });
    } catch { fail(); }
    return () => { active = false; window.clearTimeout(timeout); worker?.terminate(); };
  }, [key, enabled, visible, attempt]);
  return { result: enabled && visible && state?.key === key ? state.result : undefined, error: enabled && visible && state?.key === key ? state.error : undefined, retry: () => setAttempt((value) => value + 1) };
}
