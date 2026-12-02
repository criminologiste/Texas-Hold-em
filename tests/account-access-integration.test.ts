import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { io, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AccountAuthView, PlayerSession, RoomView } from '../shared/types.js';

const base = 'http://127.0.0.1:3196';
let directory: string, server: ChildProcess, adminToken: string;
const accounts: AccountAuthView[] = [], sessions: PlayerSession[] = [], sockets: Socket[] = [];
const states = new Map<Socket, RoomView>();
function http(route: string, method = 'GET', body?: unknown, token?: string) {
  return fetch(base + route, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), 'X-Registration-Flow': 'approval' }, body: body ? JSON.stringify(body) : undefined });
}
async function start() {
  server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { env: { ...process.env, PORT: '3196', DATA_DIR: directory, ADMIN_USERNAME: 'access-admin', ADMIN_PASSWORD: 'access-password', SESSION_SECRET: 'access-secret' }, stdio: 'pipe' });
  for (let i = 0; i < 80; i++) {
    try { if ((await http('/api/health')).ok) return; } catch { /* Startup. */ }
    if (server.exitCode !== null) throw new Error('Access test server exited');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Access test server startup timeout');
}
async function stop() { if (server?.exitCode === null) { const done = new Promise((resolve) => server.once('exit', resolve)); server.kill(); await done; } }
function event<T = unknown>(socket: Socket, name: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { socket.off(name, receive); reject(new Error(`Timeout ${name}`)); }, 5000);
    function receive(value: T) { clearTimeout(timeout); resolve(value); }
    socket.once(name, receive);
  });
}
function ack(socket: Socket, name: string, payload?: unknown): Promise<{ ok: boolean; peers?: string[] }> {
  return new Promise((resolve, reject) => {
    const callback = (error: Error | null, result: { ok: boolean }) => error ? reject(error) : resolve(result);
    if (payload === undefined) socket.timeout(5000).emit(name, callback);
    else socket.timeout(5000).emit(name, payload, callback);
  });
}
beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'poker-access-http-')); await start();
  adminToken = (await (await http('/api/admin/login', 'POST', { username: 'access-admin', password: 'access-password' })).json()).token;
  for (let i = 0; i < 3; i++) {
    const input = { username: `access_${i}`, displayName: `牌友${i}`, password: 'test-password' };
    const receipt = await (await http('/api/account/register', 'POST', input)).json();
    expect((await http(`/api/admin/accounts/${receipt.id}/review`, 'POST', { decision: 'approve', expectedStatus: 'pending' }, adminToken)).ok).toBe(true);
    accounts.push(await (await http('/api/account/login', 'POST', input)).json());
    const session = await (await http(i === 0 ? '/api/rooms' : '/api/rooms/join', 'POST', i === 0 ? { name: '禁用集成测试', maxPlayers: 3 } : { code: sessions[0].roomCode }, accounts[i].token)).json();
    sessions.push(session);
    const socket = io(base, { auth: { token: session.token }, transports: ['websocket'], reconnection: false }); sockets.push(socket);
    socket.on('room:state', (state) => states.set(socket, state)); await event(socket, 'room:state');
  }
}, 20_000);
afterAll(async () => { sockets.forEach((socket) => socket.disconnect()); await stop(); if (directory) await rm(directory, { recursive: true, force: true }); });

describe.sequential('account access revocation over real HTTP and sockets', () => {
  it('denies unauthorized password resets and malformed credentials', async () => {
    const route = `/api/admin/accounts/${accounts[0].account.id}/password`;
    for (const token of [undefined, accounts[0].token]) expect((await http(route, 'POST', { password: 'new-test-password', expectedVersion: 0 }, token)).status).toBe(401);
    expect((await http(route, 'POST', { password: 'short', expectedVersion: 0 }, adminToken)).status).toBe(400);
  });
  it('requires administrator authority and does not permit approval bypass', async () => {
    const route = `/api/admin/accounts/${accounts[0].account.id}/access`;
    for (const token of [undefined, accounts[0].token, accounts[1].token]) expect((await http(route, 'POST', { enabled: false, expectedVersion: 0 }, token)).status).toBe(401);
    expect((await http(route, 'POST', { enabled: 'false', expectedVersion: 0 }, adminToken)).status).toBe(400);
    const receipt = await (await http('/api/account/register', 'POST', { username: 'access_pending', displayName: '待审核', password: 'test-password' })).json();
    expect((await http(`/api/admin/accounts/${receipt.id}/access`, 'POST', { enabled: true, expectedVersion: 0 }, adminToken)).status).toBe(409);
  });
  it('immediately removes a playing owner, closes voice and allows the other players to act', async () => {
    for (const socket of sockets) { expect((await ack(socket, 'voice:join')).ok).toBe(true); await ack(socket, 'room:ready', { ready: true }); }
    const voiceLeft = event(sockets[1], 'voice:peer-left'), disabled = event<string>(sockets[0], 'account:disabled'), disconnected = event(sockets[0], 'disconnect');
    const nextState = event<RoomView>(sockets[1], 'room:state');
    const result = await http(`/api/admin/accounts/${accounts[0].account.id}/access`, 'POST', { enabled: false, expectedVersion: 0, note: '禁用验收原因' }, adminToken);
    expect(result.status).toBe(200); expect((await result.json()).status).toBe('disabled');
    expect(await disabled).toContain('禁用验收原因'); await disconnected; await voiceLeft;
    const state = await nextState; expect(state.ownerId).toBe(sessions[1].playerId);
    expect(state.status).toBe('playing'); expect(state.players.find((p) => p.id === sessions[0].playerId)?.leaving).toBe(true);
    const remaining = [sockets[1], sockets[2]];
    const actor = remaining.find((socket) => { const view = states.get(socket)!; return view.players.find((p) => p.id === view.meId)?.seat === view.table?.turnSeat; })!;
    expect((await ack(actor, 'game:action', { type: 'call' })).ok).toBe(true);
    const peers = await ack(sockets[1], 'voice:join'); expect(peers.peers).toHaveLength(1);
    const reconnect = io(base, { auth: { token: sessions[0].token }, transports: ['websocket'], reconnection: false }); sockets.push(reconnect);
    expect((await event<Error>(reconnect, 'connect_error')).message).toContain('失效');
  });
  it('denies all authenticated capabilities, preserves other accounts and rejects stale decisions', async () => {
    const token = accounts[0].token;
    const login = await http('/api/account/login', 'POST', { username: 'access_0', password: 'test-password' });
    expect(login.status).toBe(403); expect((await login.json()).code).toBe('ACCOUNT_DISABLED');
    expect((await http('/api/account/login', 'POST', { username: 'access_0', password: 'wrong' })).status).toBe(401);
    for (const route of ['/api/account/me', '/api/rooms', '/api/voice/ice']) expect((await http(route, 'GET', undefined, token)).status).toBe(403);
    for (const route of ['/api/rooms', '/api/rooms/join']) expect((await http(route, 'POST', { code: sessions[0].roomCode, name: '绕过禁用' }, token)).status).toBe(403);
    expect((await http('/api/account/profile', 'PATCH', { displayName: '绕过' }, token)).status).toBe(403);
    expect((await http('/api/account/avatar', 'POST', {}, token)).status).toBe(403);
    expect((await http(`/api/admin/accounts/${accounts[0].account.id}/access`, 'POST', { enabled: true, expectedVersion: 0 }, adminToken)).status).toBe(409);
    expect((await http('/api/account/me', 'GET', undefined, accounts[1].token)).status).toBe(200);
    const listed = await (await http('/api/admin/accounts?status=disabled', 'GET', undefined, adminToken)).json();
    expect(listed.items).toHaveLength(1); expect(JSON.stringify(listed)).not.toMatch(/password|Hash|Salt|token/);
  });
  it('persists disabled status across restart and requires fresh login after re-enabling', async () => {
    const oldToken = accounts[0].token;
    const before = JSON.parse(await readFile(path.join(directory, 'accounts.json'), 'utf8'));
    sockets.forEach((socket) => socket.disconnect()); await stop(); await start();
    expect((await http('/api/account/me', 'GET', undefined, oldToken)).status).toBe(403);
    const enabled = await http(`/api/admin/accounts/${accounts[0].account.id}/access`, 'POST', { enabled: true, expectedVersion: 1 }, adminToken);
    expect(enabled.status).toBe(200);
    expect((await http('/api/account/me', 'GET', undefined, oldToken)).status).toBe(401);
    const login = await http('/api/account/login', 'POST', { username: 'access_0', password: 'test-password' }); expect(login.status).toBe(200);
    const fresh = await login.json(); expect(fresh.token).not.toBe(oldToken); expect(fresh.gameSession).toBeNull();
    expect((await http('/api/rooms', 'POST', { name: '恢复后牌局' }, fresh.token)).status).toBe(201);
    const after = JSON.parse(await readFile(path.join(directory, 'accounts.json'), 'utf8'));
    expect(after.slice(1)).toEqual(before.slice(1));
    for (const key of ['id', 'username', 'displayName', 'avatarUrl', 'passwordSalt', 'passwordHash', 'createdAt']) expect(after[0][key]).toEqual(before[0][key]);
  }, 20_000);
  it('revokes a live room session on reset, denies the old password and allows fresh login', async () => {
    const before = JSON.parse(await readFile(path.join(directory, 'accounts.json'), 'utf8'));
    const auth = await (await http('/api/account/login', 'POST', { username: 'access_0', password: 'test-password' })).json();
    const session = auth.gameSession;
    expect(session).not.toBeNull();
    const socket = io(base, { auth: { token: session.token }, transports: ['websocket'], reconnection: false }); sockets.push(socket); await event(socket, 'room:state');
    const revoked = event<string>(socket, 'account:session-revoked'), disconnected = event(socket, 'disconnect');
    const response = await http(`/api/admin/accounts/${auth.account.id}/password`, 'POST', { password: 'reset-password-2026', expectedVersion: 2 }, adminToken);
    expect(response.status).toBe(200); expect(JSON.stringify(await response.json())).not.toMatch(/reset-password|passwordHash|passwordSalt/);
    expect(await revoked).toContain('重置'); await disconnected;
    expect((await http('/api/account/me', 'GET', undefined, auth.token)).status).toBe(401);
    expect((await http('/api/account/login', 'POST', { username: 'access_0', password: 'test-password' })).status).toBe(401);
    const fresh = await (await http('/api/account/login', 'POST', { username: 'access_0', password: 'reset-password-2026' })).json();
    expect(fresh.token).toBeTruthy(); expect(fresh.gameSession).toBeNull();
    const after = JSON.parse(await readFile(path.join(directory, 'accounts.json'), 'utf8'));
    expect(after.slice(1)).toEqual(before.slice(1));
  });
});
