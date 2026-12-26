import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    globalSetup: ['./src/test/global-setup.ts'],
    // DB test files truncate a shared database, so files must not run concurrently.
    fileParallelism: false,
    // Seeding and password hashing are slow on Docker Desktop.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
