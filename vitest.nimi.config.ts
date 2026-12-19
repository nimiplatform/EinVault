import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/nimi/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
