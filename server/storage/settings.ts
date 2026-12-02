import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AppSettings } from '../../shared/types.js';

export const DEFAULT_SETTINGS: AppSettings = {
  initialStack: 1000,
  smallBlind: 10,
  bigBlind: 20,
  blindIncreaseEveryHands: 0,
  blindMultiplier: 2,
  defaultMaxPlayers: 6,
  turnSeconds: 30,
  intermissionSeconds: 7,
  showdownSeconds: 18,
  maxRooms: 50,
  maxVoiceSeconds: 30,
  quickMessages: ['轮到你了', '打得不错', '我想想', '好运！', '下把见真章', '稍等一下'],
};

export class SettingsStore {
  private settings: AppSettings = { ...DEFAULT_SETTINGS };
  private readonly filePath: string;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'settings.json');
  }

  async load() {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      const data = JSON.parse(await readFile(this.filePath, 'utf8')) as Partial<AppSettings>;
      this.settings = { ...DEFAULT_SETTINGS, ...data };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.error('读取设置失败，使用默认值', error);
      await this.save(this.settings);
    }
  }

  get(): AppSettings {
    return { ...this.settings, quickMessages: [...this.settings.quickMessages] };
  }

  async save(settings: AppSettings) {
    this.settings = { ...settings, quickMessages: [...settings.quickMessages] };
    const temporary = `${this.filePath}.tmp`;
    await writeFile(temporary, `${JSON.stringify(this.settings, null, 2)}\n`, 'utf8');
    await rename(temporary, this.filePath);
  }
}
