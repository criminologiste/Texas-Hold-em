import { AccountStore } from '../server/storage/accounts.js';
import type { AccountAuthView, RegistrationReceipt } from '../shared/types.js';

/** Test fixtures still register and receive a real HTTP administrator approval.
 * A read-only login through the same AccountStore avoids consuming the shared
 * HTTP login throttle for dozens of unrelated game fixtures. Dedicated tests
 * verify the complete public registration/login flow without this helper. */
const queues = new Map<string, Promise<unknown>>();
export function approvedTestAccount(baseUrl: string, dataDir: string, secret: string, adminToken: string, input: { username: string; password: string; displayName: string }): Promise<AccountAuthView> {
  // Serialize fixture readers with fixture writes on Windows, where a concurrent
  // read handle can temporarily prevent an atomic rename of accounts.json.
  const pending = (queues.get(baseUrl) ?? Promise.resolve()).then(() => provision(baseUrl, dataDir, secret, adminToken, input));
  queues.set(baseUrl, pending.catch(() => undefined));
  return pending;
}

async function provision(baseUrl: string, dataDir: string, secret: string, adminToken: string, input: { username: string; password: string; displayName: string }): Promise<AccountAuthView> {
  if (!/^http:\/\/127\.0\.0\.1:(3198|3199|3301)$/.test(baseUrl)) throw new Error('Fixture helper is restricted to isolated test servers');
  const application = await fetch(`${baseUrl}/api/account/register`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Registration-Flow': 'approval' }, body: JSON.stringify(input) });
  if (application.status !== 202) throw new Error(await application.text());
  const receipt = await application.json() as RegistrationReceipt;
  const approval = await fetch(`${baseUrl}/api/admin/accounts/${receipt.id}/review`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` }, body: JSON.stringify({ decision: 'approve', expectedStatus: 'pending' }) });
  if (!approval.ok) throw new Error(await approval.text());
  const reader = new AccountStore(dataDir, secret);
  await reader.load();
  const login = await reader.login(input.username, input.password);
  if (!login) throw new Error('Approved fixture login failed');
  return { ...login, gameSession: null };
}
