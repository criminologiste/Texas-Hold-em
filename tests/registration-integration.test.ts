import { spawn, type ChildProcess } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { io, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AccountStore } from '../server/storage/accounts.js';
import type { AccountAuthView, RegistrationReceipt, RoomView } from '../shared/types.js';

const base = 'http://127.0.0.1:3197';
const secret = 'registration-integration-secret';
let directory: string, server: ChildProcess, adminToken: string, legacyAuth: AccountAuthView;
let application: RegistrationReceipt, enabledAuth: AccountAuthView;
const clients: Socket[] = [];
const headers = (token?: string): Record<string, string> => token ? { Authorization: `Bearer ${token}` } : {};
function http(route: string, method = 'GET', body?: unknown, token?: string, approval = true) {
  return fetch(base + route, { method, headers: { ...headers(token), ...(body ? { 'Content-Type': 'application/json' } : {}), ...(approval ? { 'X-Registration-Flow': 'approval' } : {}) }, body: body ? JSON.stringify(body) : undefined });
}
async function start() {
  server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { env: { ...process.env, PORT: '3197', DATA_DIR: directory, ADMIN_USERNAME: 'review-admin', ADMIN_PASSWORD: 'review-password', SESSION_SECRET: secret }, stdio: 'pipe' });
  for (let i = 0; i < 80; i++) {
    try { if ((await http('/api/health')).ok) return; } catch { /* Server startup. */ }
    if (server.exitCode !== null) throw new Error('Registration server failed to start');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Registration server startup timed out');
}
async function stop() { if (server?.exitCode === null) { const done = new Promise((resolve) => server.once('exit', resolve)); server.kill(); await done; } }
function forgedToken(id: string) {
  const payload = Buffer.from(JSON.stringify({ sub: id, exp: Date.now() + 60_000, type: 'account' })).toString('base64url');
  return `${payload}.${createHmac('sha256', secret).update(payload).digest('base64url')}`;
}
beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'poker-registration-'));
  const seed = new AccountStore(directory, secret); await seed.load();
  const old = await seed.register('legacy_player', 'legacy-password', '旧账号');
  await seed.review(old.id, 'approve', 'pending', 'fixture');
  legacyAuth = { ...(await seed.login('legacy_player', 'legacy-password'))!, gameSession: null };
  const raw = JSON.parse(await readFile(path.join(directory, 'accounts.json'), 'utf8'));
  delete raw[0].status; delete raw[0].reviewedAt; delete raw[0].reviewedBy; delete raw[0].reviewNote;
  await writeFile(path.join(directory, 'accounts.json'), JSON.stringify(raw));
  await start();
  const login = await http('/api/admin/login', 'POST', { username: 'review-admin', password: 'review-password' });
  adminToken = (await login.json()).token;
}, 20_000);
afterAll(async () => { clients.forEach((client) => client.disconnect()); await stop(); if (directory) await rm(directory, { recursive: true, force: true }); });

describe.sequential('registration approval over real HTTP and sockets', () => {
  it('keeps existing accounts and existing account tokens usable after migration', async () => {
    expect((await http('/api/account/me', 'GET', undefined, legacyAuth.token)).status).toBe(200);
    const login = await http('/api/account/login', 'POST', { username: 'legacy_player', password: 'legacy-password' });
    expect(login.status).toBe(200);
    const record = JSON.parse(await readFile(path.join(directory, 'accounts.json'), 'utf8'))[0];
    expect(record.status).toBe('approved');
  });
  it('creates a pending application without credentials and blocks all account capabilities', async () => {
    const registered = await http('/api/account/register', 'POST', { username: 'review_candidate', password: 'candidate-password', displayName: '待审核' });
    expect(registered.status).toBe(202); application = await registered.json();
    expect(application.status).toBe('pending'); expect(application).not.toHaveProperty('token'); expect(application).not.toHaveProperty('gameSession');
    const wrong = await http('/api/account/login', 'POST', { username: application.username, password: 'wrong' });
    expect(wrong.status).toBe(401);
    const waiting = await http('/api/account/login', 'POST', { username: application.username, password: 'candidate-password' });
    expect(waiting.status).toBe(403); expect((await waiting.json()).code).toBe('ACCOUNT_PENDING');
    const signedButUnapproved = forgedToken(application.id);
    for (const route of ['/api/account/me', '/api/rooms', '/api/voice/ice']) expect((await http(route, 'GET', undefined, signedButUnapproved)).status).toBe(401);
    expect((await http('/api/rooms', 'POST', { name: '非法房间' }, signedButUnapproved)).status).toBe(401);
    expect((await http('/api/rooms/join', 'POST', { code: 'ABCDEF' }, signedButUnapproved)).status).toBe(401);
    expect((await http('/api/account/profile', 'PATCH', { displayName: '绕过审核' }, signedButUnapproved)).status).toBe(401);
    const avatar = await fetch(base + '/api/account/avatar', { method: 'POST', headers: { ...headers(signedButUnapproved), 'Content-Type': 'image/png' }, body: Buffer.alloc(128) });
    expect(avatar.status).toBe(401);
    for (const route of ['/api/admin/accounts', '/api/rooms/history']) expect((await http(route, 'GET', undefined, signedButUnapproved)).ok).toBe(false);
    const socket = io(base, { auth: { token: application.id.repeat(3) }, transports: ['websocket'], reconnection: false }); clients.push(socket);
    const denied = await new Promise<string>((resolve, reject) => { socket.once('connect_error', (error) => resolve(error.message)); socket.once('connect', () => reject(new Error('Pending account connected'))); });
    expect(denied).toContain('失效');
  });
  it('rejects self-approval and keeps legacy clients on the pending/error path', async () => {
    const spoof = await http('/api/account/register', 'POST', { username: 'spoof_status', password: 'test-password', displayName: '伪造', status: 'approved' });
    expect(spoof.status).toBe(400);
    const oldClient = await http('/api/account/register', 'POST', { username: 'old_client', password: 'old-password', displayName: '旧客户端' }, undefined, false);
    expect(oldClient.status).toBe(403);
    const body = await oldClient.json(); expect(body.status).toBe('pending'); expect(body).not.toHaveProperty('token');
    const payload = { decision: 'approve', expectedStatus: 'pending' };
    expect((await http(`/api/admin/accounts/${application.id}/review`, 'POST', payload)).status).toBe(401);
    expect((await http(`/api/admin/accounts/${application.id}/review`, 'POST', payload, legacyAuth.token)).status).toBe(401);
    expect((await http('/api/admin/accounts', 'GET', undefined, legacyAuth.token)).status).toBe(401);
  });
  it('persists rejection, prevents stale decisions and enables login only after administrator approval', async () => {
    const rejected = await http(`/api/admin/accounts/${application.id}/review`, 'POST', { decision: 'reject', expectedStatus: 'pending', note: '请联系管理员确认身份' }, adminToken);
    expect(rejected.status).toBe(200);
    const afterReject = await http('/api/account/login', 'POST', { username: application.username, password: 'candidate-password' });
    expect(afterReject.status).toBe(403); expect((await afterReject.json()).error).toContain('请联系管理员确认身份');
    expect((await http(`/api/admin/accounts/${application.id}/review`, 'POST', { decision: 'approve', expectedStatus: 'pending' }, adminToken)).status).toBe(409);
    const approved = await http(`/api/admin/accounts/${application.id}/review`, 'POST', { decision: 'approve', expectedStatus: 'rejected' }, adminToken);
    expect(approved.status).toBe(200); expect((await approved.json()).reviewedBy).toBe('review-admin');
    const login = await http('/api/account/login', 'POST', { username: application.username, password: 'candidate-password' });
    expect(login.status).toBe(200); enabledAuth = await login.json();
    expect(enabledAuth.token).toBeTruthy();
    const listing = await http('/api/admin/accounts?status=approved&q=review_candidate', 'GET', undefined, adminToken);
    const list = await listing.json(); expect(list.items).toHaveLength(1);
    expect(JSON.stringify(list)).not.toMatch(/password|Salt|Hash|token/);
    const created = await http('/api/rooms', 'POST', { name: '审核后牌局' }, enabledAuth.token);
    expect(created.status).toBe(201); const session = await created.json();
    const socket = io(base, { auth: { token: session.token }, transports: ['websocket'], reconnection: false }); clients.push(socket);
    const state = await new Promise<RoomView>((resolve, reject) => { socket.once('room:state', resolve); socket.once('connect_error', reject); });
    expect(state.meId).toBe(session.playerId); expect(state.status).toBe('waiting');
  });
  it('keeps approvals and unapproved accounts correct across server restarts', async () => {
    const rawBefore = await readFile(path.join(directory, 'accounts.json'), 'utf8');
    clients.forEach((client) => client.disconnect());
    await stop(); await start();
    expect((await http('/api/account/me', 'GET', undefined, enabledAuth.token)).status).toBe(200);
    expect((await http('/api/account/me', 'GET', undefined, legacyAuth.token)).status).toBe(200);
    const pending = await http('/api/account/login', 'POST', { username: 'old_client', password: 'old-password' });
    expect(pending.status).toBe(403);
    expect(await readFile(path.join(directory, 'accounts.json'), 'utf8')).toBe(rawBefore);
  }, 20_000);
});
