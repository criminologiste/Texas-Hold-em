import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    environmentMatchGlobs: [['tests/**/*.test.tsx', 'jsdom']],
    coverage: { reporter: ['text', 'html'] },
  },
});
