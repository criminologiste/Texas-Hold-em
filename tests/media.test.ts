import { describe, expect, it } from 'vitest';
import { inferTrackName, nextTrackId } from '../src/lib/media.js';

describe('music filename recognition', () => {
  it('removes extensions and normalizes separators', () => {
    expect(inferTrackName('late-night_table-theme.mp3')).toBe('late night table theme');
    expect(inferTrackName('牌局 背景音乐.ogg')).toBe('牌局 背景音乐');
  });

  it('uses a safe fallback and caps display length', () => {
    expect(inferTrackName('.mp3')).toBe('背景音乐');
    expect(inferTrackName(`${'a'.repeat(60)}.wav`)).toHaveLength(40);
  });
});

describe('music playback order', () => {
  const ids = ['a', 'b', 'c'];

  it('repeats one track and wraps sequential playback', () => {
    expect(nextTrackId(ids, 'b', 'single')).toBe('b');
    expect(nextTrackId(ids, 'c', 'sequence')).toBe('a');
    expect(nextTrackId(ids, null, 'sequence')).toBe('a');
  });

  it('uses deterministic shuffle candidates without immediate repeats', () => {
    expect(nextTrackId(ids, 'b', 'shuffle', () => 0)).toBe('a');
    expect(nextTrackId(ids, 'b', 'shuffle', () => 0.99)).toBe('c');
    expect(nextTrackId(['a'], 'a', 'shuffle')).toBe('a');
  });
});
