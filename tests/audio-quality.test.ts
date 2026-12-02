import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { soundClipDuration } from '../server/storage/sound-clips.js';
it('ships consistently leveled, unclipped recordings with quiet natural tails and accurate server durations', async () => {
  const quality = JSON.parse(await readFile('public/sound-clips/r21-quality.json', 'utf8')) as Array<{ status: string; afterLUFS: string; peak: string }>;
  const mastered = quality.filter((item) => item.status === 'remastered');
  expect(mastered.length).toBeGreaterThanOrEqual(39);
  for (const item of mastered) { expect(Math.abs(Number(item.afterLUFS) + 20)).toBeLessThan(1); expect(Number(item.peak)).toBeLessThanOrEqual(-1.8); }
  const profiles = JSON.parse(await readFile('public/audio-profiles.json', 'utf8')) as { sounds: Record<string, { url: string; duration: number }>; music: Record<string, number> };
  for (const item of Object.values(profiles.sounds)) {
    const bytes = await readFile('public' + item.url);
    expect(Math.abs(soundClipDuration(bytes) - item.duration)).toBeLessThan(.002);
    for (let index = bytes.length - 480; index < bytes.length; index += 2) expect(Math.abs(bytes.readInt16LE(index))).toBeLessThan(80);
  }
  expect(Object.keys(profiles.music).length).toBe(19);
  for (const gain of Object.values(profiles.music)) { expect(gain).toBeGreaterThan(0); expect(gain).toBeLessThanOrEqual(1); }
});
it('keeps speech enhancement restrained, verifies final audio and includes four complete new selections', async () => {
  const rows = JSON.parse(await readFile('public/sound-clips/r22-quality.json', 'utf8')) as Array<{ new: boolean; url: string; lufs: number; peak: number; duration: number; minSpectralGain: number }>;
  expect(rows.filter((row) => row.new)).toHaveLength(4);
  expect(rows.filter((row) => !row.new)).toHaveLength(37);
  for (const row of rows) {
    expect(Math.abs(row.lufs + 20)).toBeLessThan(1); expect(row.peak).toBeLessThanOrEqual(-1.8);
    expect(row.minSpectralGain).toBeGreaterThanOrEqual(.579); // Avoid speech-erasing hard gates.
    const bytes = await readFile('public' + row.url);
    expect(Math.abs(soundClipDuration(bytes) - row.duration)).toBeLessThan(.002);
    for (let i = bytes.length - 480; i < bytes.length; i += 2) expect(Math.abs(bytes.readInt16LE(i))).toBeLessThan(80);
  }
});
