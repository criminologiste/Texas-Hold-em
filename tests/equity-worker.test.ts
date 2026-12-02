// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEquityEstimate } from '../src/hooks/useEquityEstimate.js';
import type { EquityInput, EquityResult } from '../src/lib/holdem-equity.js';

const jobs: MockWorker[] = [];
class MockWorker {
  onmessage?: (event: MessageEvent) => void;
  onerror?: () => void;
  payload!: { key: string; input: EquityInput };
  terminate = vi.fn();
  constructor() { jobs.push(this); }
  postMessage(payload: typeof this.payload) { this.payload = payload; }
  reply(value: number) { this.onmessage?.({ data: { key: this.payload.key, result: { equity: value, win: value, tie: 0, loss: 1 - value, samples: 6000, method: 'simulation' } satisfies EquityResult } } as MessageEvent); }
}
const initial: EquityInput = { holeCards: ['As', 'Ah'], community: [], opponents: 1 };
beforeEach(() => { vi.useFakeTimers(); jobs.length = 0; vi.stubGlobal('Worker', MockWorker); Object.defineProperty(document, 'hidden', { value: false, configurable: true }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('equity worker lifecycle', () => {
  it('sends only allowed inputs and rejects cancelled or out-of-order results', () => {
    const hook = renderHook(({ input }) => useEquityEstimate(input, true), { initialProps: { input: initial } });
    expect(Object.keys(jobs[0].payload.input).sort()).toEqual(['community', 'holeCards', 'opponents']);
    act(() => jobs[0].reply(.85)); expect(hook.result.current.result?.equity).toBe(.85);
    hook.rerender({ input: { ...initial, community: ['2c', '3d', 'Kh'] } });
    expect(jobs[0].terminate).toHaveBeenCalled(); expect(hook.result.current.result).toBeUndefined();
    act(() => jobs[0].reply(.99)); expect(hook.result.current.result).toBeUndefined();
    act(() => jobs[1].reply(.75)); expect(hook.result.current.result?.equity).toBe(.75);
    hook.rerender({ input: { ...initial, holeCards: ['Ah', 'As'], community: ['Kh', '3d', '2c'] } });
    expect(jobs.length).toBe(2);
  });
  it('stops work when disabled or backgrounded and recalculates on return', () => {
    const hook = renderHook(({ enabled }) => useEquityEstimate(initial, enabled), { initialProps: { enabled: true } });
    hook.rerender({ enabled: false }); expect(jobs[0].terminate).toHaveBeenCalled();
    hook.rerender({ enabled: true }); expect(jobs.length).toBe(2);
    act(() => { Object.defineProperty(document, 'hidden', { value: true }); document.dispatchEvent(new Event('visibilitychange')); });
    expect(jobs[1].terminate).toHaveBeenCalled(); expect(hook.result.current.result).toBeUndefined();
    act(() => { Object.defineProperty(document, 'hidden', { value: false }); document.dispatchEvent(new Event('visibilitychange')); });
    expect(jobs.length).toBe(3);
    hook.unmount(); expect(jobs[2].terminate).toHaveBeenCalled();
  });
  it('times out, ignores a late result, and supports retry without blocking controls', () => {
    const hook = renderHook(() => useEquityEstimate(initial, true));
    act(() => vi.advanceTimersByTime(12_000));
    expect(hook.result.current.error).toBeTruthy(); expect(jobs[0].terminate).toHaveBeenCalled();
    act(() => jobs[0].reply(.9)); expect(hook.result.current.result).toBeUndefined();
    act(() => hook.result.current.retry());
    expect(hook.result.current.error).toBeUndefined();
    act(() => jobs[1].reply(.85));
    expect(hook.result.current.result?.equity).toBe(.85);
  });
});
