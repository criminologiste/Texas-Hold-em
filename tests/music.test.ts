import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MusicStore } from '../server/storage/music.js';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('MusicStore', () => {
  it('persists uploaded track metadata and removes tracks by id', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'poker-music-'));
    directories.push(directory);
    const store = new MusicStore(directory);
    await store.load();
    const created = await store.add({ name: '测试曲目', url: '/music/test.ogg', mimeType: 'audio/ogg', size: 1024 });

    const reloaded = new MusicStore(directory);
    await reloaded.load();
    expect(reloaded.list()).toEqual([{ ...created, playbackGain: 1 }]);
    const leveled = new MusicStore(directory, { '/music/test.ogg': .25 }); await leveled.load();
    expect(leveled.list()[0]).toMatchObject({ id: created.id, url: created.url, playbackGain: .25 });
    expect(await reloaded.remove(created.id)).toEqual(created);
    expect(reloaded.list()).toEqual([]);
    expect(await reloaded.remove('missing')).toBeNull();
  });
});
