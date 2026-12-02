import { estimateEquity, type EquityInput } from './holdem-equity';

self.onmessage = (event: MessageEvent<{ key: string; input: EquityInput }>) => {
  const { key, input } = event.data;
  try { self.postMessage({ key, result: estimateEquity(input) }); }
  catch { self.postMessage({ key, error: '暂时无法估算' }); }
};
