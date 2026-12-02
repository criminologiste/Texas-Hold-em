import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { nanoid } from 'nanoid';
import type { SoundClip, SoundClipLibrary, SoundClipSettings } from '../../shared/types.js';
import { BUILTIN_SOUND_CLIPS } from '../../shared/builtin-sound-clips.js';
import { PokerRuleError } from '../poker/engine.js';
import { MAX_SOUND_BYTES, MAX_SOUND_SECONDS } from '../../shared/audio-limits.js';

export const DEFAULT_SOUND_SETTINGS: SoundClipSettings = { enabled: true, userCooldownSeconds: 15, roomCooldownSeconds: 5 };

export function soundClipDuration(bytes: Buffer): number {
  if (bytes.length < 100 || bytes.length > MAX_SOUND_BYTES || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE') throw new PokerRuleError('请选择 0.3–20 秒的语音片段');
  // A canonical PCM WAV produced by the uploader; derive duration from samples.
  if (bytes.toString('ascii', 12, 16) !== 'fmt ' || bytes.readUInt32LE(16) !== 16 || bytes.readUInt16LE(20) !== 1 || bytes.readUInt16LE(22) !== 1 || bytes.readUInt32LE(24) !== 24000 || bytes.readUInt32LE(28) !== 48000 || bytes.readUInt16LE(32) !== 2 || bytes.readUInt16LE(34) !== 16 || bytes.toString('ascii', 36, 40) !== 'data' || bytes.readUInt32LE(40) !== bytes.length - 44 || bytes.readUInt32LE(4) !== bytes.length - 8 || (bytes.length - 44) % 2) throw new PokerRuleError('音效格式无效，请通过管理页重新上传');
  const duration = (bytes.length - 44) / 48000;
  if (duration < .3 || duration > MAX_SOUND_SECONDS) throw new PokerRuleError('音效时长需为 0.3–20 秒');
  return Math.ceil(duration * 1000) / 1000;
}

export class SoundClipStore {
  private state: { items: SoundClip[]; disabledBuiltins: string[]; settings: SoundClipSettings } = { items: [], disabledBuiltins: [], settings: { ...DEFAULT_SOUND_SETTINGS } };
  private queue: Promise<unknown> = Promise.resolve();
  private readonly file: string;
  constructor(dataDir: string, private readonly remasters: Record<string, { url: string; duration: number }> = {}) { this.file = path.join(dataDir, 'sound-clips.json'); }
  async load() {
    await mkdir(path.dirname(this.file), { recursive: true });
    try { this.state = JSON.parse(await readFile(this.file, 'utf8')); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  }
  list(admin = false): SoundClipLibrary {
    const items = [...BUILTIN_SOUND_CLIPS.map((clip) => ({ ...clip, enabled: !this.state.disabledBuiltins.includes(clip.id) })), ...this.state.items.map((clip) => ({ ...clip }))];
    const upgraded = items.map((item) => this.remasters[item.url] ? { ...item, ...this.remasters[item.url] } : item);
    return { items: admin ? upgraded : upgraded.filter((clip) => clip.enabled), settings: { ...this.state.settings } };
  }
  get(id: string): SoundClip | null { return this.list().items.find((item) => item.id === id) ?? null; }
  add(values: Pick<SoundClip, 'name' | 'category' | 'url' | 'duration' | 'source'>) {
    return this.serial(async () => {
      if (this.state.items.length >= 100) throw new PokerRuleError('最多保留 100 条自定义音效');
      const clip: SoundClip = { ...values, id: nanoid(12), enabled: true, builtIn: false, createdAt: Date.now() };
      await this.commit({ ...this.state, items: [...this.state.items, clip] }); return clip;
    });
  }
  setEnabled(id: string, enabled: boolean) {
    return this.serial(async () => {
      if (!this.list(true).items.some((item) => item.id === id)) throw new PokerRuleError('音效不存在');
      const disabledBuiltins = this.state.disabledBuiltins.filter((item) => item !== id);
      if (BUILTIN_SOUND_CLIPS.some((item) => item.id === id) && !enabled) disabledBuiltins.push(id);
      await this.commit({ ...this.state, disabledBuiltins, items: this.state.items.map((item) => item.id === id ? { ...item, enabled } : item) });
    });
  }
  remove(id: string) {
    return this.serial(async () => {
      const clip = this.state.items.find((item) => item.id === id);
      if (!clip) throw new PokerRuleError('自定义音效不存在');
      await this.commit({ ...this.state, items: this.state.items.filter((item) => item.id !== id) }); return clip;
    });
  }
  saveSettings(settings: SoundClipSettings) { return this.serial(() => this.commit({ ...this.state, settings: { ...settings } })); }
  private serial<T>(operation: () => Promise<T>): Promise<T> { const pending = this.queue.then(operation); this.queue = pending.catch(() => undefined); return pending; }
  private async commit(next: typeof this.state) {
    await writeFile(this.file + '.tmp', JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
    await rename(this.file + '.tmp', this.file); this.state = next;
  }
}
