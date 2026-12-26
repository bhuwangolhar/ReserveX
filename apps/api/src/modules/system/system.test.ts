import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { createTestDatabase } from '../../test/database';
import { buildSilentLogger, buildTestEnv } from '../../test/helpers';
import { createSystemRepository } from './system.repository';

const database = createTestDatabase();
const app = createApp({ env: buildTestEnv(), logger: buildSilentLogger(), db: database.db });
const URL_PATH = '/api/v1/system/metadata/seed.version';
const seedVersion = () => createSystemRepository(database.db).upsert('seed.version', '1');

beforeEach(() => database.reset());
afterAll(() => database.close());

describe('GET /api/v1/system/metadata/:key', () => {
  it('returns the seeded value without timestamps by default', async () => {
    await seedVersion();
    const res = await request(app).get(URL_PATH).expect(200);
    expect(res.body).toEqual({ key: 'seed.version', value: '1' });
  });

  it('includes updatedAt on request', async () => {
    await seedVersion();
    const res = await request(app).get(`${URL_PATH}?includeUpdatedAt=true`).expect(200);
    expect((res.body as { updatedAt: string }).updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
  });

  it('returns 404 before seeding', async () => {
    await request(app).get(URL_PATH).expect(404);
  });

  it('rejects a key that is not public', async () => {
    await request(app).get('/api/v1/system/metadata/secret').expect(400);
  });

  it('rejects an invalid query value', async () => {
    await request(app).get(`${URL_PATH}?includeUpdatedAt=yes`).expect(400);
  });
});
