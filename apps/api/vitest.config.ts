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
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // The load and stress tools are run, not unit tested.
      exclude: [
        'src/**/*.test.ts',
        'src/test/**',
        'src/generated/**',
        'src/load/**',
        'src/stress/**',
      ],
      reporter: ['text-summary', 'html'],
      // Only where a mistake costs a seat or money. A floor a little under what the tests reach.
      thresholds: {
        'src/modules/holds/**': { statements: 95, branches: 90, functions: 95, lines: 95 },
        'src/modules/bookings/**': { statements: 92, branches: 82, functions: 95, lines: 95 },
        'src/common/payments/**': { statements: 92, branches: 85, functions: 92, lines: 95 },
      },
    },
  },
});
