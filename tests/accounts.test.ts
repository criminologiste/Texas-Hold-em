import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountStore } from '../server/storage/accounts.js';
import { createHmac } from 'node:crypto';

const directories: string[] = [];
vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  return { ...actual, rename: vi.fn(actual.rename) };
});

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('AccountStore', () => {
  it('resets passwords without revealing them, revokes tokens and preserves account review state', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'poker-password-reset-')); directories.push(directory);
    const store = new AccountStore(directory, 'reset-secret'); await store.load();
    const receipt = await store.register('reset_user', 'original-password', '重置测试');
    await store.resetPassword(receipt.id, 'pending-password', 0, 'admin');
    await expect(store.login(receipt.username, 'pending-password')).rejects.toThrow('等待管理员审核');
    await store.review(receipt.id, 'approve', 'pending', 'admin');
    const auth = (await store.login(receipt.username, 'pending-password'))!;
    vi.mocked(rename).mockRejectedValueOnce(new Error('disk unavailable'));
    await expect(store.resetPassword(receipt.id, 'failed-password', 1, 'admin')).rejects.toThrow('disk unavailable');
    expect(store.authenticate(auth.token)).not.toBeNull();
    const reset = await store.resetPassword(receipt.id, 'new-password-123', 1, 'admin');
    expect(reset).toMatchObject({ status: 'approved', accessVersion: 2, credentialChangedBy: 'admin' });
    expect(JSON.stringify(reset)).not.toMatch(/new-password|passwordHash|passwordSalt|"password"/);
    expect(store.authenticate(auth.token)).toBeNull();
    expect(await store.login(receipt.username, 'pending-password')).toBeNull();
    expect(await store.login(receipt.username, 'new-password-123')).not.toBeNull();
    await store.setAccess(receipt.id, false, 2, 'admin');
    await store.resetPassword(receipt.id, 'disabled-new-password', 3, 'admin');
    await expect(store.login(receipt.username, 'disabled-new-password')).rejects.toThrow('禁用');
    await expect(store.resetPassword(receipt.id, 'stale-password', 3, 'admin')).rejects.toThrow('状态已变化');
    const reloaded = new AccountStore(directory, 'reset-secret'); await reloaded.load();
    await expect(reloaded.login(receipt.username, 'disabled-new-password')).rejects.toThrow('禁用');
    const raw = await readFile(path.join(directory, 'accounts.json'), 'utf8');
    expect(raw).not.toContain('disabled-new-password'); expect(raw).not.toContain('new-password-123');
    await expect(store.resetPassword(receipt.id, 'short', 4, 'admin')).rejects.toThrow('8–72');
  });
  it('disables existing accounts, preserves identity and permanently revokes old and legacy tokens', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'poker-access-')); directories.push(directory);
    const store = new AccountStore(directory, 'test-secret'); await store.load();
    const receipt = await store.register('access_user', 'test-password', '已有牌友');
    await expect(store.setAccess(receipt.id, true, 0, 'admin')).rejects.toThrow('状态已变化');
    await store.review(receipt.id, 'approve', 'pending', 'reviewer');
    const auth = (await store.login(receipt.username, 'test-password'))!;
    const payload = Buffer.from(JSON.stringify({ sub: receipt.id, exp: Date.now() + 60_000, type: 'account' })).toString('base64url');
    const legacyToken = `${payload}.${createHmac('sha256', 'test-secret').update(payload).digest('base64url')}`;
    expect(store.authenticate(legacyToken)?.id).toBe(receipt.id);
    const before = JSON.parse(await readFile(path.join(directory, 'accounts.json'), 'utf8'))[0];
    const disabled = await store.setAccess(receipt.id, false, 0, 'operator', '管理员处理');
    expect(disabled).toMatchObject({ status: 'disabled', accessVersion: 1, accessChangedBy: 'operator', reviewedBy: 'reviewer' });
    expect(store.get(receipt.id)).toBeNull(); expect(store.authenticate(auth.token)).toBeNull();
    await expect(store.login(receipt.username, 'test-password')).rejects.toThrow('管理员处理');
    expect(await store.login(receipt.username, 'wrong-password')).toBeNull();
    await expect(store.updateProfile(receipt.id, { displayName: '绕过禁用' })).rejects.toThrow();
    await expect(store.review(receipt.id, 'approve', 'pending', 'admin')).rejects.toThrow();
    const reloaded = new AccountStore(directory, 'test-secret'); await reloaded.load();
    expect(reloaded.listReviews('disabled').counts.disabled).toBe(1);
    expect(reloaded.authenticate(legacyToken)).toBeNull();
    await expect(reloaded.setAccess(receipt.id, true, 0, 'admin')).rejects.toThrow('状态已变化');
    await reloaded.setAccess(receipt.id, true, 1, 'admin');
    expect(reloaded.authenticate(auth.token)).toBeNull(); expect(reloaded.authenticate(legacyToken)).toBeNull();
    const fresh = (await reloaded.login(receipt.username, 'test-password'))!;
    expect(reloaded.authenticate(fresh.token)?.displayName).toBe('已有牌友');
    const after = JSON.parse(await readFile(path.join(directory, 'accounts.json'), 'utf8'))[0];
    for (const key of ['id', 'username', 'createdAt', 'displayName', 'avatarUrl', 'passwordSalt', 'passwordHash', 'reviewedAt', 'reviewedBy']) expect(after[key]).toEqual(before[key]);
    expect(JSON.stringify(reloaded.listReviews('approved'))).not.toMatch(/password|Salt|Hash|token/);
  });

  it('fails safely on access write errors, serializes concurrent decisions and checks status after password hashing', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'poker-access-race-')); directories.push(directory);
    const store = new AccountStore(directory, 'test-secret'); await store.load();
    const receipt = await store.register('access_race', 'test-password', '并发禁用'); await store.review(receipt.id, 'approve', 'pending', 'admin');
    const auth = (await store.login(receipt.username, 'test-password'))!;
    vi.mocked(rename).mockRejectedValueOnce(new Error('disk unavailable'));
    await expect(store.setAccess(receipt.id, false, 0, 'admin')).rejects.toThrow('disk unavailable');
    expect(store.authenticate(auth.token)).not.toBeNull();
    const login = store.login(receipt.username, 'test-password').then(() => 'allowed', () => 'denied');
    const results = await Promise.allSettled([store.setAccess(receipt.id, false, 0, 'admin'), store.setAccess(receipt.id, false, 0, 'other')]);
    expect(results.map((item) => item.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await login).toBe('denied');
    vi.mocked(rename).mockRejectedValueOnce(new Error('disk unavailable'));
    await expect(store.setAccess(receipt.id, true, 1, 'admin')).rejects.toThrow('disk unavailable');
    expect(store.get(receipt.id)).toBeNull();
    expect(JSON.parse(await readFile(path.join(directory, 'accounts.json'), 'utf8'))[0].status).toBe('disabled');
  });
  it('registers, authenticates and persists an account without storing plaintext passwords', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'poker-accounts-'));
    directories.push(directory);
    const store = new AccountStore(directory, 'account-test-secret');
    await store.load();
    const created = await store.register('PokerUser', 'strong-password', '牌手');
    expect(created.status).toBe('pending');
    expect(created).not.toHaveProperty('token');
    await expect(store.login('PokerUser', 'strong-password')).rejects.toThrow('等待管理员审核');
    expect(store.get(created.id)).toBeNull();
    await store.review(created.id, 'approve', 'pending', 'admin');
    const auth = (await store.login('PokerUser', 'strong-password'))!;
    expect(store.authenticate(auth.token)?.displayName).toBe('牌手');
    expect(await store.login('pokeruser', 'wrong-password')).toBeNull();
    expect((await store.login('POKERUSER', 'strong-password'))?.account.id).toBe(created.id);

    const raw = await readFile(path.join(directory, 'accounts.json'), 'utf8');
    expect(raw).not.toContain('strong-password');
    expect(raw).toContain('passwordHash');

    const reloaded = new AccountStore(directory, 'account-test-secret');
    await reloaded.load();
    expect(reloaded.authenticate(auth.token)?.username).toBe('PokerUser');
    expect(reloaded.authenticate(`${auth.token}.extra`)).toBeNull();
  });

  it('rejects duplicate usernames and persists profile updates', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'poker-accounts-'));
    directories.push(directory);
    const store = new AccountStore(directory, 'account-test-secret');
    await store.load();
    const created = await store.register('unique_user', 'strong-password', '旧名字');
    await expect(store.register('UNIQUE_USER', 'another-password', '别人')).rejects.toThrow('用户名已存在');
    await expect(store.updateProfile(created.id, { displayName: '未审核修改' })).rejects.toThrow('尚未启用');
    await store.review(created.id, 'approve', 'pending', 'admin');
    const updated = await store.updateProfile(created.id, { displayName: '新名字', avatarUrl: '/avatars/avatar.png' });
    expect(updated).toMatchObject({ displayName: '新名字', avatarUrl: '/avatars/avatar.png' });
  });

  it('persists rejection and permits explicit reconsideration without exposing hashes', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'poker-review-')); directories.push(directory);
    const store = new AccountStore(directory, 'test-secret'); await store.load();
    const receipt = await store.register('rejected_user', 'test-password', '待审核牌友');
    await store.review(receipt.id, 'reject', 'pending', 'test-admin', '请先联系房主');
    expect(await store.login('rejected_user', 'wrong')).toBeNull();
    await expect(store.login('rejected_user', 'test-password')).rejects.toThrow('请先联系房主');
    const reloaded = new AccountStore(directory, 'test-secret'); await reloaded.load();
    const list = reloaded.listReviews('rejected');
    expect(list.items[0]).toMatchObject({ status: 'rejected', reviewedBy: 'test-admin', reviewNote: '请先联系房主' });
    expect(JSON.stringify(list)).not.toMatch(/password|Hash|Salt|token/);
    await expect(reloaded.review(receipt.id, 'approve', 'pending', 'admin')).rejects.toThrow('已被处理');
    await reloaded.review(receipt.id, 'approve', 'rejected', 'admin');
    expect((await reloaded.login('rejected_user', 'test-password'))?.token).toBeTruthy();
  });

  it('serializes conflicting decisions and does not enable an account if disk writing fails', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'poker-review-race-')); directories.push(directory);
    const store = new AccountStore(directory, 'test-secret'); await store.load();
    const receipt = await store.register('concurrent_user', 'test-password', '并发审核');
    vi.mocked(rename).mockRejectedValueOnce(new Error('disk unavailable'));
    await expect(store.review(receipt.id, 'approve', 'pending', 'admin')).rejects.toThrow('disk unavailable');
    expect(store.get(receipt.id)).toBeNull();
    expect(JSON.parse(await readFile(path.join(directory, 'accounts.json'), 'utf8'))[0].status).toBe('pending');
    const decisions = await Promise.allSettled([store.review(receipt.id, 'approve', 'pending', 'admin'), store.review(receipt.id, 'reject', 'pending', 'other-admin')]);
    expect(decisions.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(store.listReviews('approved').items[0].reviewedBy).toBe('admin');
    await expect(store.review(receipt.id, 'reject', 'pending', 'admin')).rejects.toThrow('已被处理');
  });

  it('migrates only legacy accounts and leaves pending/rejected accounts unusable on reload', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'poker-review-legacy-')); directories.push(directory);
    const store = new AccountStore(directory, 'test-secret'); await store.load();
    const legacy = await store.register('legacy_user', 'test-password', '旧牌友');
    await store.register('pending_user', 'test-password', '新牌友');
    const file = path.join(directory, 'accounts.json');
    const original = JSON.parse(await readFile(file, 'utf8'));
    delete original[0].status;
    await writeFile(file, JSON.stringify(original));
    const loaded = new AccountStore(directory, 'test-secret'); await loaded.load();
    expect(loaded.get(legacy.id)?.username).toBe('legacy_user');
    expect(loaded.listReviews('pending').items.map((item) => item.username)).toEqual(['pending_user']);
    expect(JSON.parse(await readFile(file, 'utf8'))[0].status).toBe('approved');
    original[0].status = 'invalid-state';
    const corrupt = JSON.stringify(original); await writeFile(file, corrupt);
    await expect(new AccountStore(directory, 'test-secret').load()).rejects.toThrow('审核状态无效');
    expect(await readFile(file, 'utf8')).toBe(corrupt);
  });

  it('reserves usernames during concurrent pending registration and filters review pages', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'poker-review-duplicates-')); directories.push(directory);
    const store = new AccountStore(directory, 'test-secret'); await store.load();
    const results = await Promise.allSettled([store.register('dupe_user', 'test-password', '甲'), store.register('DUPE_USER', 'test-password', '乙')]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    await store.register('another_user', 'test-password', '另一位');
    const page = store.listReviews('pending', '', 2, 1);
    expect(page.total).toBe(2); expect(page.items).toHaveLength(1);
    expect(store.listReviews('pending', '另一位').items[0].username).toBe('another_user');
  });
});
