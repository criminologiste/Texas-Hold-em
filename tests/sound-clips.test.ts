import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SoundClipStore, soundClipDuration } from '../server/storage/sound-clips.js';
import { BUILTIN_SOUND_CLIPS } from '../shared/builtin-sound-clips.js';

const directories: string[] = [];
afterEach(async () => { for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true }); });
describe('sound clip library', () => {
  it('accepts a complete 20-second recording but rejects any longer PCM payload', async () => {
    const source = await readFile('public' + BUILTIN_SOUND_CLIPS[0].url);
    const make = (seconds: number) => { const bytes = Buffer.alloc(44 + seconds * 48000); source.copy(bytes, 0, 0, 44); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.writeUInt32LE(bytes.length - 44, 40); return bytes; };
    expect(soundClipDuration(make(20))).toBe(20);
    expect(() => soundClipDuration(make(21))).toThrow('20 秒');
  });
  it('validates curated clips against actual PCM duration and rejects forged length/format', async () => {
    expect(BUILTIN_SOUND_CLIPS.length).toBeGreaterThanOrEqual(5);
    for (const clip of BUILTIN_SOUND_CLIPS) {
      const bytes = await readFile('public' + clip.url);
      expect(Math.abs(soundClipDuration(bytes) - clip.duration)).toBeLessThan(.002);
      const forged = Buffer.from(bytes); forged.writeUInt32LE(10, 40);
      expect(() => soundClipDuration(forged)).toThrow();
    }
    expect(() => soundClipDuration(Buffer.alloc(400000))).toThrow();
    expect(() => soundClipDuration(Buffer.from('<script>alert(1)</script>'))).toThrow();
  });
  it('persists enablement and limits, hides disabled clips and supports uploaded audio lifecycle', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'sound-clips-')); directories.push(directory);
    const store = new SoundClipStore(directory); await store.load();
    await store.setEnabled(BUILTIN_SOUND_CLIPS[0].id, false);
    expect(store.get(BUILTIN_SOUND_CLIPS[0].id)).toBeNull();
    expect(store.list(true).items.find((item) => item.id === BUILTIN_SOUND_CLIPS[0].id)?.enabled).toBe(false);
    const uploaded = await store.add({ name: '测试录音', category: '朋友', source: '自录', url: '/sound-uploads/test.wav', duration: 1 });
    await store.saveSettings({ enabled: false, userCooldownSeconds: 20, roomCooldownSeconds: 6 });
    const loaded = new SoundClipStore(directory); await loaded.load();
    expect(loaded.list().settings).toEqual({ enabled: false, userCooldownSeconds: 20, roomCooldownSeconds: 6 });
    expect(loaded.get(uploaded.id)?.name).toBe('测试录音');
    await loaded.remove(uploaded.id); expect(loaded.get(uploaded.id)).toBeNull();
    await loaded.setEnabled(BUILTIN_SOUND_CLIPS[0].id, true); expect(loaded.get(BUILTIN_SOUND_CLIPS[0].id)).not.toBeNull();
    await expect(loaded.remove(BUILTIN_SOUND_CLIPS[0].id)).rejects.toThrow();
  });
});
