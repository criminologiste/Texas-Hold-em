import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BackgroundStore, backgroundDimensions } from '../server/storage/backgrounds.js';

const dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });
describe('background upload validation and persistence', () => {
  it('accepts actual PNG and JPEG assets and rejects mismatched content types', async () => {
    const png = await readFile('src/assets/felt-texture.png');
    const jpg = await readFile('src/assets/scenes/scene-grand.jpg');
    expect(backgroundDimensions(png, 'image/png').width).toBeGreaterThanOrEqual(320);
    expect(backgroundDimensions(jpg, 'image/jpeg').width).toBeGreaterThanOrEqual(320);
    expect(() => backgroundDimensions(jpg, 'image/png')).toThrow('有效');
    expect(() => backgroundDimensions(png, 'image/svg+xml')).toThrow('有效');
    expect(() => backgroundDimensions(jpg.subarray(0, 200), 'image/jpeg')).toThrow('有效');
  });
  it('bounds dimensions and rejects excessive or malformed data without loops', () => {
    const png = Buffer.alloc(40); Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(png);
    png.writeUInt32BE(99_999, 16); png.writeUInt32BE(999, 20);
    expect(() => backgroundDimensions(png, 'image/png')).toThrow('像素');
    expect(() => backgroundDimensions(Buffer.alloc(4 * 1024 * 1024 + 1), 'image/png')).toThrow('4MB');
    for (let length = 32; length < 250; length++) {
      const jpeg = Buffer.alloc(length); jpeg.writeUInt16BE(0xffd8); jpeg.writeUInt16BE(0xffd9, length - 2); jpeg[2] = 0xff; jpeg[3] = 0xe0;
      expect(() => backgroundDimensions(jpeg, 'image/jpeg')).toThrow('有效');
    }
  });
  it('serializes concurrent edits and survives reload without losing other items', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'poker-backgrounds-')); dirs.push(dir);
    const store = new BackgroundStore(dir); await store.load();
    const input = { name: '自定义景色', url: '/backgrounds/fixture.webp', width: 1920, height: 1080, size: 40_000 };
    const [first, second] = await Promise.all([store.add(input), store.add({ ...input, name: '第二张' })]);
    await Promise.all([store.remove(first.id), store.add({ ...input, name: '第三张' })]);
    const loaded = new BackgroundStore(dir); await loaded.load();
    expect(loaded.list()).toHaveLength(2);
    expect(loaded.list().some((item) => item.id === second.id)).toBe(true);
    expect(await loaded.remove('missing')).toBeNull();
  });
});
