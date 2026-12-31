import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { toLogSafeError } from '../../common/errors/log-safe-error';
import { createUnitOfWork } from '../../common/unit-of-work';
import { createTestDatabase } from '../../test/database';
import { buildCapturingLogger } from '../../test/helpers';
import { createSystemRepository } from './system.repository';

const database = createTestDatabase();
const repository = createSystemRepository(database.db);
const unitOfWork = createUnitOfWork(database.db);

beforeEach(() => database.reset());
afterAll(() => database.close());

describe('system repository', () => {
  it('returns undefined for a missing key', async () => {
    await expect(repository.findByKey('nope')).resolves.toBeUndefined();
  });

  it('inserts and reads back a row', async () => {
    await repository.upsert('k', 'v');
    await expect(repository.findByKey('k')).resolves.toMatchObject({ key: 'k', value: 'v' });
  });

  it('updates in place and lets the trigger advance updated_at', async () => {
    const first = await repository.upsert('k', '1');
    await sleep(10);
    const second = await repository.upsert('k', '2');

    expect(second.value).toBe('2');
    expect(second.createdAt).toEqual(first.createdAt);
    expect(second.updatedAt.getTime()).toBeGreaterThan(first.updatedAt.getTime());
  });

  it('is protected by the database CHECK constraint', async () => {
    const error: unknown = await repository.upsert('   ', 'x').catch((reason: unknown) => reason);
    expect(toLogSafeError(error)).toMatchObject({
      code: '23514',
      constraint: 'ck_app_metadata_key_not_blank',
    });
  });

  it('reads database timestamps back as the correct instant', async () => {
    // The database's clock, not this machine's: Docker Desktop's VM can drift from the host.
    const now = async () =>
      (await database.pool.query<{ ms: string }>('select extract(epoch from now()) * 1000 as ms'))
        .rows[0]!.ms;
    const before = Number(await now());
    const row = await repository.upsert('k', 'v');
    expect(Math.abs(row.createdAt.getTime() - before)).toBeLessThan(5_000);

    const { rows } = await database.pool.query<{ TimeZone: string }>('show timezone');
    expect(rows[0]?.TimeZone).toBe('UTC');
  });
});

describe('unit of work', () => {
  it('commits when the callback resolves', async () => {
    await unitOfWork((tx) => createSystemRepository(tx).upsert('saved', '1'));
    await expect(repository.findByKey('saved')).resolves.toBeDefined();
  });

  it('rolls back when the callback throws', async () => {
    await expect(
      unitOfWork(async (tx) => {
        await createSystemRepository(tx).upsert('lost', '1');
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    await expect(repository.findByKey('lost')).resolves.toBeUndefined();
  });

  it('hides uncommitted writes from other connections', async () => {
    await unitOfWork(async (tx) => {
      await createSystemRepository(tx).upsert('pending', '1');
      await expect(repository.findByKey('pending')).resolves.toBeUndefined();
    });
  });
});

describe('log-safe database errors', () => {
  const SECRET = 'super-secret-value';
  const insert = (key: string) => database.db.appMetadata.create({ data: { key, value: SECRET } });

  async function logged(work: () => PromiseLike<unknown>): Promise<string> {
    const error: unknown = await Promise.resolve()
      .then(work)
      .catch((reason: unknown) => reason);
    const { logger, lines } = buildCapturingLogger();
    logger.error({ err: toLogSafeError(error) }, 'query failed');
    return lines.join('');
  }

  it.each([
    ['a duplicate key', async () => (await insert('dup'), insert('dup')), '23505'],
    ['a failed CHECK (Postgres echoes the row)', () => insert(' '), '23514'],
    [
      'a failed raw query',
      () => database.db.$executeRaw`insert into app_metadata (key, value) values (' ', ${SECRET})`,
      '23514',
    ],
    [
      'an invalid argument (Prisma echoes the call)',
      () => database.db.appMetadata.create({ data: { key: SECRET, value: 5 as never } }),
      'DatabaseError',
    ],
  ])('keeps values out of the logs for %s', async (_name, work, expected) => {
    const output = await logged(work);
    expect(output).not.toContain(SECRET);
    expect(output).toContain(expected);
  });
});
