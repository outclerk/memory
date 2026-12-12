import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    silent: 'passed-only',
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text'],
      include: ['src/**/*.ts'],
    },
  },
});
