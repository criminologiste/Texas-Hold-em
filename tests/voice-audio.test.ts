import { describe, expect, it } from 'vitest';
import { downsample, encodePcm16 } from '../src/hooks/useRealtimeVoice.js';

describe('real-time voice PCM fallback', () => {
  it('downsamples browser audio to the 16 kHz relay format', () => {
    const source = new Float32Array(480).fill(0.5);
    const output = downsample(source, 48_000, 16_000);
    expect(output).toHaveLength(160);
    expect(output.every((sample) => Math.abs(sample - 0.5) < 0.0001)).toBe(true);
  });

  it('clamps and encodes floating-point samples as signed PCM16', () => {
    expect([...encodePcm16(new Float32Array([-2, -1, 0, 1, 2]))]).toEqual([-32768, -32768, 0, 32767, 32767]);
  });
});
