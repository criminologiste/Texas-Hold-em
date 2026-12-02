import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const publicRoot = path.resolve('public/live2d');
const modelRoot = path.join(publicRoot, 'models/HyperdimensionNeptunia');
const modelNames = ['vert_normal', 'noir', 'nepmaid', 'blanc_normal', 'histoire', 'nepgear', 'neptune_classic', 'vert_classic', 'noir_santa', 'vert_swimwear'];

describe('bundled Live2D and scene assets', () => {
  it('ships the runtime, license, and every file required by all dealer models', async () => {
    expect((await stat(path.join(publicRoot, 'live2d.min.js'))).size).toBeGreaterThan(100_000);
    expect((await stat(path.join(publicRoot, 'LICENSE.live2d-widget.txt'))).size).toBeGreaterThan(10_000);

    for (const modelName of modelNames) {
      const directory = path.join(modelRoot, modelName);
      const setting = JSON.parse(await readFile(path.join(directory, 'index.json'), 'utf8')) as {
        model: string;
        physics?: string;
        pose: string;
        textures: string[];
      };
      const required = [setting.model, ...(setting.physics ? [setting.physics] : []), setting.pose, ...setting.textures];
      for (const relativePath of required) {
        expect((await stat(path.resolve(directory, relativePath))).size).toBeGreaterThan(0);
      }
    }

    for (const index of [0, 1, 2]) {
      expect((await stat(path.join(modelRoot, `general/mtn/idle_0${index}.mtn`))).size).toBeGreaterThan(0);
    }
  });

  it('ships all full-scene backgrounds at useful display resolution', async () => {
    for (const name of ['scene-grand.jpg', 'scene-neon.jpg', 'scene-rooftop.jpg']) {
      expect((await stat(path.resolve('src/assets/scenes', name))).size).toBeGreaterThan(250_000);
    }
  });

  it('ships complete Cubism models with local textures, physics and idle motions', async () => {
    for (const id of ['vert-summer', 'atago', 'belfast', 'st-louis']) expect((await stat(path.join(publicRoot, 'previews', `${id}.png`))).size).toBeGreaterThan(1000);
    expect((await stat(path.join(publicRoot, 'live2dcubismcore.min.js'))).size).toBeGreaterThan(100_000);
    for (const id of ['aidang_2', 'beierfasite_2', 'shengluyisi_2']) {
      const directory = path.join(publicRoot, 'models/AzurLane', id);
      const config = JSON.parse(await readFile(path.join(directory, 'index.model3.json'), 'utf8'));
      const refs = config.FileReferences;
      expect(refs.Motions.Idle.length).toBeGreaterThanOrEqual(1);
      for (const file of [refs.Moc, refs.Physics, ...refs.Textures, ...refs.Motions.Idle.map((motion: { File: string }) => motion.File)]) {
        expect(path.resolve(directory, file).startsWith(directory)).toBe(true);
        expect((await stat(path.join(directory, file))).size).toBeGreaterThan(0);
      }
      for (const motion of refs.Motions.Idle) {
        const data = JSON.parse(await readFile(path.join(directory, motion.File), 'utf8'));
        expect(data.Curves.length).toBeGreaterThan(0);
      }
    }
  });
});
