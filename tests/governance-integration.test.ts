import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { io, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { approvedTestAccount } from './approved-account.js';

const url = 'http://127.0.0.1:3198';
let processUnderTest: ChildProcess;
let directory: string;
let adminToken: string;
const clients: Socket[] = [];
beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'poker-r9-test-'));
  processUnderTest = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { env: { ...process.env, PORT: '3198', DATA_DIR: directory, ADMIN_PASSWORD: 'r9-test-password', SESSION_SECRET: 'r9-test-secret' }, stdio: 'pipe' });
  for (let attempt = 0; attempt < 80; attempt++) {
    try { if ((await fetch(`${url}/api/health`)).ok) break; } catch { /* Starting the isolated server. */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  adminToken = (await json('/api/admin/login', { username: 'admin', password: 'r9-test-password' })).token;
}, 20_000);
afterAll(async () => {
  clients.forEach((client) => client.disconnect());
  if (processUnderTest && processUnderTest.exitCode === null) { const exit = new Promise((resolve) => processUnderTest.once('exit', resolve)); processUnderTest.kill(); await exit; }
  if (directory) await rm(directory, { recursive: true, force: true });
});
async function json(route: string, body: unknown, token?: string) {
  const response = await fetch(`${url}${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}
function event<T = unknown>(client: Socket, name: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { client.off(name, receive); reject(new Error(`timeout: ${name}`)); }, 5000);
    function receive(value: T) { clearTimeout(timeout); resolve(value); }
    client.once(name, receive);
  });
}
function ack(client: Socket, name: string, payload?: unknown): Promise<{ ok: boolean; error?: string; peers?: string[] }> {
  return new Promise((resolve, reject) => {
    const handler = (error: Error | null, result: { ok: boolean }) => error ? reject(error) : resolve(result);
    if (payload === undefined) client.timeout(5000).emit(name, handler);
    else client.timeout(5000).emit(name, payload, handler);
  });
}

it('enforces background admin permissions, signature limits, throttling and deletion', async () => {
  const bytes = await readFile('src/assets/scenes/scene-grand.jpg');
  expect((await fetch(`${url}/api/admin/backgrounds`, { method: 'POST', body: bytes })).status).toBe(401);
  const headers = { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'image/jpeg', 'X-Background-Name': encodeURIComponent('管理员上传背景') };
  expect((await fetch(`${url}/api/admin/backgrounds`, { method: 'POST', headers, body: Buffer.alloc(1024) })).status).toBe(400);
  expect((await fetch(`${url}/api/admin/backgrounds`, { method: 'POST', headers, body: Buffer.alloc(4 * 1024 * 1024 + 1) })).status).toBe(413);
  const start = Date.now();
  const response = await fetch(`${url}/api/admin/backgrounds`, { method: 'POST', headers, body: bytes });
  expect(response.status).toBe(201);
  expect(Date.now() - start).toBeGreaterThan(bytes.length * 1000 / 750_000 - 250);
  const item = await response.json();
  expect(item.name).toBe('管理员上传背景');
  expect(item.width).toBeGreaterThanOrEqual(320);
  const image = await fetch(`${url}${item.url}`);
  expect(image.headers.get('content-type')).toContain('image/jpeg');
  expect(Buffer.from(await image.arrayBuffer())).toEqual(bytes);
  expect(JSON.parse(await readFile(path.join(directory, 'backgrounds.json'), 'utf8'))[0].id).toBe(item.id);
  expect((await fetch(`${url}/api/admin/backgrounds/${item.id}`, { method: 'DELETE' })).status).toBe(401);
  expect((await fetch(`${url}/api/admin/backgrounds/${item.id}`, { method: 'DELETE', headers })).status).toBe(204);
  expect(await (await fetch(`${url}/api/backgrounds`)).json()).toEqual([]);
  expect((await fetch(`${url}${item.url}`, { headers: { Accept: 'image/*' } })).status).toBe(404);
}, 20_000);

it('serves curated clips, validates uploads and enforces sound cooldowns over real sockets', async () => {
  const ownerAuth = await approvedTestAccount(url, directory, 'r9-test-secret', adminToken, { username: 'sound_owner', displayName: '音效房主', password: 'test-password' });
  const guestAuth = await approvedTestAccount(url, directory, 'r9-test-secret', adminToken, { username: 'sound_guest', displayName: '音效朋友', password: 'test-password' });
  const headers = { Authorization: `Bearer ${adminToken}` };
  const library = await (await fetch(url + '/api/sound-clips')).json();
  expect(library.items.length).toBeGreaterThanOrEqual(6);
  const seed = await readFile('public/sound-clips/french-check.wav');
  const source = Buffer.alloc(44 + 20 * 48000); seed.copy(source, 0, 0, 44);
  source.writeUInt32LE(source.length - 8, 4); source.writeUInt32LE(source.length - 44, 40);
  for (let offset = 44; offset < source.length; offset += seed.length - 44) seed.copy(source, offset, 44);
  expect((await fetch(url + '/api/admin/sound-clips', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: source })).status).toBe(401);
  expect((await fetch(url + '/api/admin/sound-clips', { method: 'POST', headers: { ...headers, 'Content-Type': 'audio/wav' }, body: Buffer.alloc(150) })).status).toBe(400);
  const uploaded = await fetch(url + '/api/admin/sound-clips', { method: 'POST', headers: { ...headers, 'Content-Type': 'audio/wav', 'X-Sound-Name': encodeURIComponent('集成测试原声'), 'X-Sound-Category': encodeURIComponent('测试分类') }, body: source });
  expect(uploaded.status).toBe(201); const clip = await uploaded.json();
  expect(clip.duration).toBe(20);
  expect(Buffer.from(await (await fetch(url + clip.url)).arrayBuffer())).toEqual(source);
  const owner = await json('/api/rooms', { name: '音效测试', maxPlayers: 2 }, ownerAuth.token);
  const guest = await json('/api/rooms/join', { code: owner.roomCode }, guestAuth.token);
  const a = io(url, { auth: { token: owner.token }, transports: ['websocket'], forceNew: true }); clients.push(a); await event(a, 'connect');
  const b = io(url, { auth: { token: guest.token }, transports: ['websocket'], forceNew: true }); clients.push(b); await event(b, 'connect');
  const received = event<{ kind: string; content: string; sound: { id: string } }>(b, 'chat:new');
  expect((await ack(a, 'sound:send', { clipId: clip.id })).ok).toBe(true);
  expect(await received).toMatchObject({ kind: 'sound', content: '集成测试原声', sound: { id: clip.id } });
  expect((await ack(a, 'sound:send', { clipId: clip.id })).ok).toBe(false);
  expect((await ack(b, 'sound:send', { clipId: clip.id })).ok).toBe(false);
  expect((await ack(b, 'chat:send', { kind: 'sound', content: clip.url })).ok).toBe(false);
  b.emit('sound:send', { clipId: 'invalid' }, 123);
  b.emit('chat:send', { kind: 'invalid', content: 'invalid' }, 123);
  b.emit('voice:signal', { targetSocketId: '', signal: {} }, 123);
  expect((await ack(b, 'sound:send', { clipId: 'invalid' })).ok).toBe(false);
  expect((await fetch(url + '/api/health')).status).toBe(200);
  const replacement = io(url, { auth: { token: owner.token }, transports: ['websocket'], forceNew: true }); clients.push(replacement);
  const cooldown = await event<{ userUntil: number; serverNow: number }>(replacement, 'sound:cooldown');
  expect(cooldown.userUntil - cooldown.serverNow).toBeGreaterThan(10000);
  expect((await ack(replacement, 'sound:send', { clipId: clip.id })).ok).toBe(false);
  expect((await fetch(url + `/api/admin/sound-clips/${clip.id}`, { method: 'PATCH', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: false }) })).status).toBe(204);
  expect((await (await fetch(url + '/api/sound-clips')).json()).items.some((item: { id: string }) => item.id === clip.id)).toBe(false);
  expect((await ack(b, 'sound:send', { clipId: clip.id })).ok).toBe(false);
  expect((await fetch(url + `/api/admin/sound-clips/${clip.id}`, { method: 'DELETE', headers })).status).toBe(204);
  expect((await fetch(url + clip.url, { headers: { Accept: 'audio/wav' } })).status).toBe(404);
  expect((await fetch(url + '/api/admin/sound-clips/settings', { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: true, userCooldownSeconds: 0, roomCooldownSeconds: 0 }) })).status).toBe(400);
  expect((await fetch(url + '/api/admin/sound-clips/settings', { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: false, userCooldownSeconds: 20, roomCooldownSeconds: 6 }) })).status).toBe(200);
  expect((await ack(b, 'sound:send', { clipId: library.items[0].id })).ok).toBe(false);
}, 20_000);

it('kicks over real sockets, revokes voice access and blocks the same account in a private room', async () => {
  const ownerAuth = await approvedTestAccount(url, directory, 'r9-test-secret', adminToken, { username: 'r9_owner', displayName: '房主', password: 'test-password' });
  const guestAuth = await approvedTestAccount(url, directory, 'r9-test-secret', adminToken, { username: 'r9_guest', displayName: '被移出者', password: 'test-password' });
  const owner = await json('/api/rooms', { name: '治理私房', visibility: 'private', password: 'private123' }, ownerAuth.token);
  const guest = await json('/api/rooms/join', { code: owner.roomCode, password: 'private123' }, guestAuth.token);
  for (const session of [owner, guest]) {
    const client = io(url, { auth: { token: session.token }, transports: ['websocket'], forceNew: true });
    clients.push(client); await event(client, 'connect');
  }
  const [a, b] = clients.slice(-2);
  expect((await ack(b, 'room:kick', { targetId: owner.playerId })).ok).toBe(false);
  await ack(a, 'voice:join'); await ack(b, 'voice:join');
  const voiceLeft = event(a, 'voice:peer-left'); const closed = event<string>(b, 'room:closed'); const disconnected = event(b, 'disconnect');
  expect((await ack(a, 'room:kick', { targetId: guest.playerId })).ok).toBe(true);
  expect(await closed).toContain('移出'); await voiceLeft; await disconnected;
  await expect(json('/api/rooms/resume', { token: guest.token })).rejects.toThrow('失效');
  await expect(json('/api/rooms/join', { code: owner.roomCode, password: 'private123' }, guestAuth.token)).rejects.toThrow('移出');
  const relogin = await json('/api/account/login', { username: 'r9_guest', password: 'test-password' });
  expect(relogin.gameSession).toBeNull();
  const replacementRoom = await json('/api/rooms', { name: '其他房间' }, guestAuth.token);
  const replacement = io(url, { auth: { token: replacementRoom.token }, transports: ['websocket'], forceNew: true });
  clients.push(replacement); await event(replacement, 'connect'); await ack(replacement, 'voice:join');
  expect((await ack(replacement, 'voice:signal', { targetSocketId: a.id, signal: { type: 'offer', sdp: 'cross-room' } })).ok).toBe(false);
  // A normal room exit also leaves the voice hub, even without disconnecting.
  await ack(replacement, 'room:leave', {});
  await expect(json('/api/rooms/resume', { token: replacementRoom.token })).rejects.toThrow('失效');
  expect((await ack(replacement, 'voice:join')).ok).toBe(false);
}, 15_000);
