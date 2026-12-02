import { createHmac, timingSafeEqual } from 'node:crypto';

function safeEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export class AdminAuth {
  constructor(
    private readonly username: string,
    private readonly password: string,
    private readonly secret: string,
  ) {}

  login(username: string, password: string): string | null {
    if (!safeEqual(username, this.username) || !safeEqual(password, this.password)) return null;
    const payload = Buffer.from(JSON.stringify({ sub: username, exp: Date.now() + 12 * 60 * 60 * 1000, type: 'admin' })).toString('base64url');
    return `${payload}.${this.sign(payload)}`;
  }

  verify(token: string | undefined): boolean {
    if (!token) return false;
    const parts = token.split('.');
    if (parts.length !== 2) return false;
    const [payload, signature] = parts;
    if (!payload || !signature || !safeEqual(signature, this.sign(payload))) return false;
    try {
      const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { sub: string; exp: number; type?: string };
      return (parsed.type === undefined || parsed.type === 'admin') && parsed.sub === this.username && parsed.exp > Date.now();
    } catch {
      return false;
    }
  }

  private sign(payload: string) {
    return createHmac('sha256', this.secret).update(payload).digest('base64url');
  }
}
