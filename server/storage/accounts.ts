import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { nanoid } from 'nanoid';
import type { AccountProfile, AccountReviewStatus, AdminAccountList, AdminAccountView, RegistrationReceipt } from '../../shared/types.js';

interface StoredAccount extends AccountProfile {
  passwordSalt: string;
  passwordHash: string;
  status: AccountReviewStatus;
  reviewedAt: number | null;
  reviewedBy: string | null;
  reviewNote: string;
  accessVersion: number;
  accessChangedAt: number | null;
  accessChangedBy: string | null;
  accessNote: string;
  passwordChangedAt?: number;
  passwordChangedBy?: string;
}

interface AccountTokenPayload {
  sub: string;
  exp: number;
  type: 'account';
  v?: number;
}

export class AccountError extends Error {}
export class AccountReviewRequired extends AccountError {
  constructor(readonly status: 'pending' | 'rejected', note = '') {
    super(status === 'pending' ? '账号正在等待管理员审核，同意后才能登录' : `注册申请未获通过${note ? `：${note}` : '，请联系管理员'}`);
  }
}
export class AccountReviewConflict extends AccountError {}
export class AccountDisabledError extends AccountError {
  constructor(note = '') { super(`账号已被管理员禁用${note ? `：${note}` : '，请联系管理员'}`); }
}

function safeEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function derivePassword(password: string, salt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, (error, key) => {
      if (error) reject(error);
      else resolve(key.toString('base64url'));
    });
  });
}

export class AccountStore {
  private readonly accounts = new Map<string, StoredAccount>();
  private readonly usernameIndex = new Map<string, string>();
  private readonly filePath: string;
  private saveQueue: Promise<unknown> = Promise.resolve();

  constructor(dataDir: string, private readonly secret: string) {
    this.filePath = path.join(dataDir, 'accounts.json');
  }

  async load() {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      const stored = JSON.parse(await readFile(this.filePath, 'utf8')) as StoredAccount[];
      if (!Array.isArray(stored)) throw new Error('账号文件格式无效');
      let migrated = false;
      for (const account of stored) {
        const legacy = !Object.hasOwn(account, 'status');
        const status = legacy ? 'approved' : account.status;
        if (!['pending', 'approved', 'rejected', 'disabled'].includes(status)) throw new Error('账号审核状态无效');
        if (account.accessVersion !== undefined && (!Number.isSafeInteger(account.accessVersion) || account.accessVersion < 0)) throw new Error('账号会话版本无效');
        migrated ||= legacy;
        this.accounts.set(account.id, { ...account, status, reviewedAt: account.reviewedAt ?? null, reviewedBy: account.reviewedBy ?? null, reviewNote: account.reviewNote ?? '', accessVersion: account.accessVersion ?? 0, accessChangedAt: account.accessChangedAt ?? null, accessChangedBy: account.accessChangedBy ?? null, accessNote: account.accessNote ?? '' });
        this.usernameIndex.set(account.username.toLocaleLowerCase(), account.id);
      }
      if (migrated) await this.persist(this.accounts);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      await this.persist(this.accounts);
    }
  }

  async register(usernameInput: string, password: string, displayName: string) {
    const username = usernameInput.trim();
    const normalized = username.toLocaleLowerCase();
    if (this.usernameIndex.has(normalized)) throw new AccountError('用户名已存在');
    const passwordSalt = randomBytes(16).toString('base64url');
    const account: StoredAccount = {
      id: nanoid(16),
      username,
      displayName: displayName.trim(),
      avatarUrl: null,
      createdAt: Date.now(),
      status: 'pending', reviewedAt: null, reviewedBy: null, reviewNote: '',
      accessVersion: 0, accessChangedAt: null, accessChangedBy: null, accessNote: '',
      passwordSalt,
      passwordHash: await derivePassword(password, passwordSalt),
    };
    return this.serial(async (): Promise<RegistrationReceipt> => {
      if (this.usernameIndex.has(normalized)) throw new AccountError('用户名已存在');
      const next = new Map(this.accounts).set(account.id, account);
      await this.persist(next);
      this.accounts.set(account.id, account);
      this.usernameIndex.set(normalized, account.id);
      return { id: account.id, username, createdAt: account.createdAt, status: 'pending', message: '申请已提交，等待管理员同意后才能登录' };
    });
  }

  async login(username: string, password: string) {
    const accountId = this.usernameIndex.get(username.trim().toLocaleLowerCase());
    const account = accountId ? this.accounts.get(accountId) : undefined;
    if (!account) return null;
    const derived = await derivePassword(password, account.passwordSalt);
    if (!safeEqual(derived, account.passwordHash)) return null;
    // Password hashing yields; use the current status after a concurrent admin decision.
    const current = this.accounts.get(account.id);
    if (!current) return null;
    if (current.passwordHash !== account.passwordHash || current.passwordSalt !== account.passwordSalt) return null;
    if (current.status === 'disabled') throw new AccountDisabledError(current.accessNote);
    if (current.status !== 'approved') throw new AccountReviewRequired(current.status, current.reviewNote);
    return { account: this.publicView(current), token: this.issueToken(current) };
  }

  authenticate(token: string | undefined): AccountProfile | null {
    const authenticated = this.tokenAccount(token);
    return authenticated?.status === 'approved' ? this.publicView(authenticated) : null;
  }

  disabledMessage(token: string | undefined): string | null {
    const account = this.tokenAccount(token, true);
    return account?.status === 'disabled' ? new AccountDisabledError(account.accessNote).message : null;
  }

  private tokenAccount(token: string | undefined, includeRevoked = false): StoredAccount | null {
    if (!token) return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payload, signature] = parts;
    if (!payload || !signature || !safeEqual(signature, this.sign(payload))) return null;
    try {
      const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as AccountTokenPayload;
      const account = parsed.type === 'account' && parsed.exp > Date.now() ? this.accounts.get(parsed.sub) : undefined;
      return account && (includeRevoked || (parsed.v ?? 0) === account.accessVersion) ? account : null;
    } catch {
      return null;
    }
  }

  get(accountId: string): AccountProfile | null {
    const account = this.accounts.get(accountId);
    return account?.status === 'approved' ? this.publicView(account) : null;
  }

  async updateProfile(accountId: string, values: { displayName?: string; avatarUrl?: string | null }) {
    return this.serial(async () => {
      const existing = this.accounts.get(accountId);
      if (!existing || existing.status !== 'approved') throw new AccountError('账号尚未启用');
      const account = { ...existing };
      if (values.displayName !== undefined) account.displayName = values.displayName.trim();
      if (values.avatarUrl !== undefined) account.avatarUrl = values.avatarUrl;
      await this.persist(new Map(this.accounts).set(accountId, account));
      this.accounts.set(accountId, account);
      return this.publicView(account);
    });
  }

  listReviews(status: AccountReviewStatus, query = '', page = 1, pageSize = 20): AdminAccountList {
    const all = [...this.accounts.values()];
    const counts = { pending: 0, approved: 0, rejected: 0, disabled: 0 };
    for (const account of all) counts[account.status]++;
    const search = query.trim().toLocaleLowerCase();
    const filtered = all.filter((account) => account.status === status && `${account.username} ${account.displayName}`.toLocaleLowerCase().includes(search)).sort((a, b) => status === 'pending' ? a.createdAt - b.createdAt : (b.reviewedAt ?? b.createdAt) - (a.reviewedAt ?? a.createdAt));
    const currentPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)));
    return { items: filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize).map((account) => this.reviewView(account)), total: filtered.length, page: currentPage, pageSize, counts };
  }

  review(accountId: string, decision: 'approve' | 'reject', expectedStatus: 'pending' | 'rejected', reviewer: string, note = '') {
    return this.serial(async () => {
      const current = this.accounts.get(accountId);
      if (!current) throw new AccountError('账号申请不存在');
      if (current.status === 'approved' || current.status !== expectedStatus) throw new AccountReviewConflict('该申请已被处理，请刷新列表');
      if (decision !== 'approve' && decision !== 'reject') throw new AccountError('审核操作无效');
      if (decision === 'reject' && current.status !== 'pending') throw new AccountReviewConflict('该申请已被处理，请刷新列表');
      const account: StoredAccount = { ...current, status: decision === 'approve' ? 'approved' : 'rejected', reviewedAt: Date.now(), reviewedBy: reviewer, reviewNote: decision === 'reject' ? note.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120) : '' };
      await this.persist(new Map(this.accounts).set(accountId, account));
      this.accounts.set(accountId, account);
      return this.reviewView(account);
    });
  }

  setAccess(accountId: string, enabled: boolean, expectedVersion: number, reviewer: string, note = '') {
    return this.serial(async () => {
      const current = this.accounts.get(accountId);
      if (!current) throw new AccountError('账号不存在');
      if (current.status !== (enabled ? 'disabled' : 'approved') || current.accessVersion !== expectedVersion) throw new AccountReviewConflict('账号状态已变化，请刷新列表后重试');
      const account: StoredAccount = { ...current, status: enabled ? 'approved' : 'disabled', accessVersion: current.accessVersion + 1, accessChangedAt: Date.now(), accessChangedBy: reviewer, accessNote: enabled ? '' : note.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120) };
      await this.persist(new Map(this.accounts).set(accountId, account));
      this.accounts.set(accountId, account);
      return this.reviewView(account);
    });
  }

  private reviewView(account: StoredAccount): AdminAccountView {
    return { ...this.publicView(account), status: account.status, reviewedAt: account.reviewedAt, reviewedBy: account.reviewedBy, reviewNote: account.reviewNote, accessVersion: account.accessVersion, accessChangedAt: account.accessChangedAt, accessChangedBy: account.accessChangedBy, accessNote: account.accessNote, credentialChangedAt: account.passwordChangedAt ?? null, credentialChangedBy: account.passwordChangedBy ?? null };
  }

  async resetPassword(accountId: string, password: string, expectedVersion: number, reviewer: string) {
    if (!this.accounts.has(accountId)) throw new AccountError('账号不存在');
    if (password.length < 8 || password.length > 72) throw new AccountError('新密码需要 8–72 位');
    const passwordSalt = randomBytes(16).toString('base64url');
    const passwordHash = await derivePassword(password, passwordSalt);
    return this.serial(async () => {
      const current = this.accounts.get(accountId);
      if (!current) throw new AccountError('账号不存在');
      if (current.accessVersion !== expectedVersion) throw new AccountReviewConflict('账号状态已变化，请刷新后重试');
      const account = { ...current, passwordSalt, passwordHash, accessVersion: current.accessVersion + 1, passwordChangedAt: Date.now(), passwordChangedBy: reviewer };
      await this.persist(new Map(this.accounts).set(accountId, account));
      this.accounts.set(accountId, account);
      return this.reviewView(account);
    });
  }

  private publicView(account: StoredAccount): AccountProfile {
    return {
      id: account.id,
      username: account.username,
      displayName: account.displayName,
      avatarUrl: account.avatarUrl,
      createdAt: account.createdAt,
    };
  }

  private issueToken(account: StoredAccount) {
    const payload = Buffer.from(JSON.stringify({ sub: account.id, exp: Date.now() + 90 * 24 * 60 * 60 * 1000, type: 'account', v: account.accessVersion })).toString('base64url');
    return `${payload}.${this.sign(payload)}`;
  }

  private sign(payload: string) {
    return createHmac('sha256', this.secret).update(payload).digest('base64url');
  }

  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const pending = this.saveQueue.then(operation);
    this.saveQueue = pending.catch(() => undefined);
    return pending;
  }

  private async persist(accounts: Map<string, StoredAccount>) {
    const temporary = `${this.filePath}.tmp`;
    await writeFile(temporary, `${JSON.stringify([...accounts.values()], null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    await rename(temporary, this.filePath);
  }
}
