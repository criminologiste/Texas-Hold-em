import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const content = [
  'NODE_ENV=development', 'PORT=3000', 'HOST=127.0.0.1',
  'ADMIN_USERNAME=admin', 'ADMIN_PASSWORD=' + randomBytes(24).toString('base64url'),
  'SESSION_SECRET=' + randomBytes(48).toString('base64url'), 'DATA_DIR=./data',
  'TURN_HOST=', 'TURN_SECRET=', 'POKER_DOMAIN=poker.example.com',
  'ACME_EMAIL=admin@example.com', 'POKER_UPSTREAM=127.0.0.1:3200', '',
].join('\n');

try {
  await writeFile(new URL('../.env', import.meta.url), content, { flag: 'wx', mode: 0o600 });
  console.log('Created .env with random credentials. Read ADMIN_PASSWORD there to sign in at /admin.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('.env already exists; no changes made.');
}
