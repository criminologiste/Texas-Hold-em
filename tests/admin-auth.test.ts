import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { AdminAuth } from '../server/services/admin-auth.js';

describe('AdminAuth', () => {
  it('issues and verifies a signed session only for valid credentials', () => {
    const auth = new AdminAuth('admin', 'strong-password', 'session-secret');
    expect(auth.login('admin', 'wrong')).toBeNull();
    const token = auth.login('admin', 'strong-password');
    expect(token).toBeTypeOf('string');
    expect(auth.verify(token!)).toBe(true);
    expect(auth.verify(`${token}x`)).toBe(false);
    expect(auth.verify(`${token}.extra`)).toBe(false);
  });
  it('preserves existing admin tokens but rejects account tokens even with a matching subject', () => {
    const auth = new AdminAuth('same-subject', 'password', 'secret');
    const signed = (type?: string) => {
      const payload = Buffer.from(JSON.stringify({ sub: 'same-subject', exp: Date.now() + 60000, ...(type ? { type } : {}) })).toString('base64url');
      return `${payload}.${createHmac('sha256', 'secret').update(payload).digest('base64url')}`;
    };
    expect(auth.verify(signed())).toBe(true);
    expect(auth.verify(signed('admin'))).toBe(true);
    expect(auth.verify(signed('account'))).toBe(false);
  });
});
