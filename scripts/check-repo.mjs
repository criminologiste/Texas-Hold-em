import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const files = [...new Set(execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean))];
const failures = [];
let total = 0;
const oldHost = ['47', '94', '193', '228'].join('.');
const privatePaths = /^(?:\.env(?:\..+)?|(?:data|artifacts|node_modules|dist|dist-server|coverage|test-results|playwright-report|\.local|\.runtime|\.remote|\.acme-helper|\.tmp[^/]*)\/)/;
const textExtensions = /\.(?:[cm]?[jt]sx?|json|md|ya?ml|html|css|conf|service|txt)$/i;

for (const file of files) {
  if (file !== '.env.example' && privatePaths.test(file)) failures.push(file + ': private/generated path is included');
  if (/\.(?:pem|key|p12|pfx|tar\.gz|tar\.xz|zip)$/i.test(file)) failures.push(file + ': credential or archive file is included');
  const absolute = path.join(root, file);
  if (!existsSync(absolute)) { failures.push(file + ': missing tracked file'); continue; }
  const stat = lstatSync(absolute);
  if (stat.isSymbolicLink()) { failures.push(file + ': review symlink before publishing'); continue; }
  if (!stat.isFile()) continue;
  total += stat.size;
  if (stat.size >= 100 * 1024 * 1024) failures.push(file + ': exceeds GitHub regular-file size limit');
  if (!textExtensions.test(file)) continue;
  const content = readFileSync(absolute, 'utf8');
  const keyMarker = ['-----BEGIN ', '(?:RSA |OPENSSH |EC )?', 'PRIVATE KEY-----'].join('');
  if (new RegExp(keyMarker).test(content) || /\bgh[pousr]_[A-Za-z0-9]{30,}\b/.test(content) || /\bAKIA[A-Z0-9]{16}\b/.test(content)) {
    failures.push(file + ': potential credential (value omitted)');
  }
  if (content.includes(oldHost)) failures.push(file + ': historical production address');
  if (file.endsWith('.md')) {
    for (const match of content.matchAll(/\]\(([^)]+)\)/g)) {
      const target = match[1].split(/\s+["']/)[0].replace(/^<|>$/g, '').split('#')[0];
      if (!target || /^(?:[a-z]+:|\/\/)/i.test(target)) continue;
      const resolved = path.resolve(path.dirname(absolute), decodeURIComponent(target));
      if (!existsSync(resolved)) failures.push(file + ': broken relative link: ' + target);
    }
  }
}
for (const required of ['README.md', 'LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md', 'CONTRIBUTING.md', 'SECURITY.md', '.env.example']) {
  if (!existsSync(path.join(root, required)) || lstatSync(path.join(root, required)).size === 0) failures.push(required + ': missing or empty');
}
if (failures.length) {
  console.error(failures.join('\n'));
  process.exitCode = 1;
} else {
  console.log('Repository checks passed: ' + files.length + ' files, ' + (total / 1024 / 1024).toFixed(1) + ' MiB.');
  console.log('Checks cover obvious credentials, private paths, file sizes and relative Markdown links; they are not a complete security or license audit.');
}
