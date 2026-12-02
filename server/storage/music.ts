import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { nanoid } from 'nanoid';
import type { MusicTrack } from '../../shared/types.js';

export class MusicStore {
  private tracks: MusicTrack[] = [];
  private readonly filePath: string;
  private saveQueue = Promise.resolve();

  constructor(dataDir: string, private readonly gains: Record<string, number> = {}) {
    this.filePath = path.join(dataDir, 'music.json');
  }

  async load() {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      this.tracks = JSON.parse(await readFile(this.filePath, 'utf8')) as MusicTrack[];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.error('读取音乐列表失败', error);
      await this.persist();
    }
  }

  list(): MusicTrack[] {
    return this.tracks.map((track) => ({ ...track, playbackGain: this.gains[track.url] ?? track.playbackGain ?? 1 })).sort((left, right) => right.createdAt - left.createdAt);
  }

  async add(values: Omit<MusicTrack, 'id' | 'createdAt'>) {
    const track: MusicTrack = { id: nanoid(12), createdAt: Date.now(), ...values };
    this.tracks.push(track);
    await this.persist();
    return track;
  }

  async remove(id: string) {
    const track = this.tracks.find((candidate) => candidate.id === id);
    if (!track) return null;
    this.tracks = this.tracks.filter((candidate) => candidate.id !== id);
    await this.persist();
    return track;
  }

  private persist() {
    const snapshot = JSON.stringify(this.tracks, null, 2);
    this.saveQueue = this.saveQueue.then(async () => {
      const temporary = `${this.filePath}.tmp`;
      await writeFile(temporary, `${snapshot}\n`, { encoding: 'utf8', mode: 0o600 });
      await rename(temporary, this.filePath);
    });
    return this.saveQueue;
  }
}
