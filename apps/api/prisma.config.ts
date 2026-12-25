import { existsSync } from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'prisma/config';

// Prisma 7 no longer reads .env by itself. Variables already set in the process win.
const envFile = path.join(import.meta.dirname, '../../.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    // The CLI (migrations) uses the direct string; the app uses the pooled DATABASE_URL.
    // Empty is fine for `prisma generate`, which never connects (Docker build, CI).
    url: process.env.DATABASE_DIRECT_URL || process.env.DATABASE_URL || '',
  },
});
