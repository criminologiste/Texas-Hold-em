import { describe, expect, it } from 'vitest';
import { validateProductionEnvironment } from '../server/config.js';

const production = { NODE_ENV: 'production', ADMIN_PASSWORD: 'test-strong-password', SESSION_SECRET: 'test-secret-with-at-least-thirty-two-characters' };

describe('production configuration', () => {
  it('allows isolated development and test environments', () => {
    expect(() => validateProductionEnvironment({ NODE_ENV: 'development' })).not.toThrow();
    expect(() => validateProductionEnvironment({ NODE_ENV: 'test' })).not.toThrow();
  });
  it('rejects missing, short or example credentials', () => {
    for (const name of ['ADMIN_PASSWORD', 'SESSION_SECRET']) {
      for (const value of ['', 'short', 'change-this-random-session-secret', 'replace-with-a-very-long-secret-value']) {
        expect(() => validateProductionEnvironment({ ...production, [name]: value })).toThrow(name);
      }
    }
  });
  it('requires a complete TURN pair and accepts explicitly configured production', () => {
    expect(() => validateProductionEnvironment(production)).not.toThrow();
    expect(() => validateProductionEnvironment({ ...production, TURN_HOST: 'turn.example.com' })).toThrow('TURN_HOST');
    expect(() => validateProductionEnvironment({ ...production, TURN_SECRET: 'independent-secret' })).toThrow('TURN_HOST');
    expect(() => validateProductionEnvironment({ ...production, TURN_HOST: 'turn.example.com', TURN_SECRET: 'independent-secret' })).not.toThrow();
  });
});
