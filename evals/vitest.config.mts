import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * Evals for the extraction prompt. They call the real model named by the
 * environment (see `providersFromEnv`), so they cost money and are never
 * part of `yarn test`: run them with `yarn eval`, before and after any
 * change to `src/extraction/prompt/system.md`. Keys come from `.env`.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['evals/**/*.test.ts'],
    env: loadEnv('development', process.cwd(), ''),
    testTimeout: 120_000,
  },
});
