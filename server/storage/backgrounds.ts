import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { nanoid } from 'nanoid';
import type { TableBackground } from '../../shared/types.js';
import { PokerRuleError } from '../poker/engine.js';

export function backgroundDimensions(bytes: Buffer, mime: string) {
  if (bytes.length < 32 || bytes.length > 4 * 1024 * 1024) throw new PokerRuleError('背景图片需小于 4MB');
  try {
    const result = readDimensions(bytes, mime);
    if (result.width < 320 || result.height < 180 || result.width > 4096 || result.height > 4096 || result.width * result.height > 12_000_000) throw new Error('dimensions');
    return { width: result.width, height: result.height };
  } catch {
    throw new PokerRuleError('请选择有效的 JPG、PNG 或 WebP 图片，尺寸 320×180 至 4096×4096，不超过 1200 万像素');
  }
}

// Narrow, bounded header validation. The admin browser decodes and re-encodes the
// image before upload; these checks independently limit server formats and size.
function readDimensions(bytes: Buffer, mime: string): { width: number; height: number } {
  if (mime === 'image/png' && bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) && bytes.readUInt32BE(8) === 13 && bytes.toString('ascii', 12, 16) === 'IHDR') {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (mime === 'image/jpeg' && bytes.readUInt16BE(0) === 0xffd8 && bytes.readUInt16BE(bytes.length - 2) === 0xffd9) {
    let offset = 2;
    while (offset + 4 <= bytes.length) {
      if (bytes[offset++] !== 0xff) break;
      while (bytes[offset] === 0xff && offset < bytes.length) offset++;
      const marker = bytes[offset++];
      if (marker === 0xda || marker === 0xd9) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      const length = bytes.readUInt16BE(offset);
      if (length < 2 || offset + length > bytes.length) break;
      if ([0xc0, 0xc1, 0xc2].includes(marker) && length >= 8) return { width: bytes.readUInt16BE(offset + 5), height: bytes.readUInt16BE(offset + 3) };
      offset += length;
    }
  }
  if (mime === 'image/webp' && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' && bytes.readUInt32LE(4) + 8 === bytes.length) {
    const chunk = bytes.toString('ascii', 12, 16);
    const length = bytes.readUInt32LE(16);
    if (length + 20 > bytes.length) throw new Error('truncated');
    if (chunk === 'VP8X' && length === 10 && !(bytes[20] & 0xc3)) return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
    if (chunk === 'VP8 ' && length >= 10 && bytes.toString('hex', 23, 26) === '9d012a') return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
    if (chunk === 'VP8L' && length >= 5 && bytes[20] === 0x2f) {
      const packed = bytes.readUInt32LE(21);
      return { width: (packed & 0x3fff) + 1, height: ((packed >>> 14) & 0x3fff) + 1 };
    }
  }
  throw new Error('format');
}

export class BackgroundStore {
  private items: TableBackground[] = [];
  private queue: Promise<unknown> = Promise.resolve();
  private readonly file: string;
  constructor(dataDir: string) { this.file = path.join(dataDir, 'backgrounds.json'); }
  async load() {
    await mkdir(path.dirname(this.file), { recursive: true });
    try { this.items = JSON.parse(await readFile(this.file, 'utf8')); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  }
  list() { return this.items.map((item) => ({ ...item })).sort((a, b) => b.createdAt - a.createdAt); }
  add(values: Omit<TableBackground, 'id' | 'createdAt'>) {
    return this.serial(async () => {
      if (this.items.length >= 100) throw new PokerRuleError('背景库已满，请先删除不需要的背景');
      const item = { ...values, id: nanoid(12), createdAt: Date.now() };
      await this.persist([...this.items, item]);
      return item;
    });
  }
  remove(id: string) {
    return this.serial(async () => {
      const item = this.items.find((candidate) => candidate.id === id);
      if (!item) return null;
      await this.persist(this.items.filter((candidate) => candidate.id !== id));
      return item;
    });
  }
  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const pending = this.queue.then(operation);
    this.queue = pending.catch(() => undefined);
    return pending;
  }
  private async persist(items: TableBackground[]) {
    await writeFile(`${this.file}.tmp`, `${JSON.stringify(items, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    await rename(`${this.file}.tmp`, this.file);
    this.items = items;
  }
}
