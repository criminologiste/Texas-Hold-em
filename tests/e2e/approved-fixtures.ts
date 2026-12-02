import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { APIRequestContext, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { approvedTestAccount } from '../approved-account.js';

export async function fixtureAdminToken(request: APIRequestContext) {
  const directory = process.env.NIGHTTABLE_E2E_DATA_DIR;
  if (!directory) throw new Error('Isolated test data directory is required');
  const filename = path.join(directory, 'fixture-admin-token');
  try { return await readFile(filename, 'utf8'); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  const response = await request.post('/api/admin/login', { data: { username: 'admin', password: 'e2e-admin-password' } });
  if (!response.ok()) throw new Error(await response.text());
  const { token } = await response.json();
  await writeFile(filename, token, { mode: 0o600 });
  return token as string;
}

export async function registerApproved(request: APIRequestContext, input: { username: string; password: string; displayName: string }) {
  return approvedTestAccount('http://127.0.0.1:3301', process.env.NIGHTTABLE_E2E_DATA_DIR!, 'e2e-secret-value', await fixtureAdminToken(request), input);
}

export async function approveUiApplicant(page: Page, request: APIRequestContext, username: string, password: string) {
  await expect(page.getByText('申请已提交，等待管理员同意', { exact: true })).toBeVisible();
  const token = await fixtureAdminToken(request);
  const response = await request.get(`/api/admin/accounts?status=pending&q=${encodeURIComponent(username)}`, { headers: { Authorization: `Bearer ${token}` } });
  const result = await response.json();
  const account = result.items.find((item: { username: string }) => item.username === username);
  if (!account) throw new Error('Missing pending fixture application');
  const approved = await request.post(`/api/admin/accounts/${account.id}/review`, { headers: { Authorization: `Bearer ${token}` }, data: { decision: 'approve', expectedStatus: 'pending' } });
  if (!approved.ok()) throw new Error(await approved.text());
  await page.getByRole('textbox', { name: '密码', exact: true }).fill(password);
  await page.getByRole('button', { name: '登录并继续', exact: true }).click();
}
