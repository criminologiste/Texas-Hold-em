import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { ACTION_VOICES, ACTION_CLIPS, actionVoiceStyle, actionVoicePack } from '../src/lib/action-voices.js';
import { soundClipDuration } from '../server/storage/sound-clips.js';

describe('original film action packs', () => {
  it('migrates synthetic and invalid preferences to the honest mixed original pack', () => {
    for (const value of ['sweet', 'mature', 'deep', null, undefined, '', 1, {}]) expect(actionVoiceStyle(value)).toBe('cinema');
    for (const pack of ACTION_VOICES) expect(actionVoicePack(pack.id)).toBe(pack);
    for (const pack of ACTION_VOICES) {
      expect(Object.keys(pack.clips).sort()).toEqual(['allin', 'call', 'check', 'fold', 'raise']);
      expect(new Set(Object.values(pack.clips)).size).toBe(5);
      for (const clip of Object.values(pack.clips)) { expect(ACTION_CLIPS[clip].speaker).toBeTruthy(); expect(ACTION_CLIPS[clip].caption).toBeTruthy(); }
    }
    expect(actionVoicePack('cinema').clips.check).toBe('tony-finish');
    expect(actionVoicePack('cinema').clips.raise).toBe('tony-vote');
  });
  it('resolves every offered original to a verified, short, nonempty film excerpt', async () => {
    const manifest = JSON.parse(await readFile('src/assets/action-originals/manifest.json', 'utf8')) as Array<{ key: string; sha256: string; duration: number; source: string; type: string }>;
    for (const pack of ACTION_VOICES) for (const key of [pack.preview, ...Object.values(pack.clips)]) {
      const item = manifest.find((entry) => entry.key === key)!;
      expect(item).toBeDefined(); expect(item.type).toBe('existing-recording'); expect(item.source).toMatch(/^https:\/\//);
      const bytes = await readFile(`src/assets/action-originals/${key}.wav`);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(item.sha256);
      expect(Math.abs(soundClipDuration(bytes) - item.duration)).toBeLessThan(.002);
      expect(item.duration).toBeGreaterThan(.3); expect(item.duration).toBeLessThan(20);
    }
    const hook = await readFile('src/hooks/useActionVoice.ts', 'utf8');
    expect(hook).not.toContain('assets/action-voices/'); expect(hook).not.toContain('speechSynthesis');
  });
});
