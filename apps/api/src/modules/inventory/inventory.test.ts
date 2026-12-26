import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createUnitOfWork, type Transaction } from '../../common/unit-of-work';
import { createTestDatabase } from '../../test/database';
import { createShowFixture } from '../../test/fixtures';
import { createShowsRepository } from '../shows';
import { generateShowInventory } from './index';

const database = createTestDatabase();
const unitOfWork = createUnitOfWork(database.db);

beforeEach(() => database.reset());
afterAll(() => database.close());

async function createPricedShow(tx: Transaction, prices: number[]) {
  const fixture = await createShowFixture(tx);
  const shows = createShowsRepository(tx);
  for (const [index, price] of prices.entries()) {
    await shows.setPrice(fixture.showId, fixture.sections[index]!.id, price);
  }
  return fixture;
}

async function inventory() {
  const { rows } = await database.pool.query<{ price: number; status: string; seats: number }>(
    `select price_paise as price, status, count(*)::int as seats
     from show_seats group by 1, 2 order by 1 desc`,
  );
  return rows;
}

describe('generateShowInventory', () => {
  it('creates one available seat per venue seat at its section price', async () => {
    const inserted = await unitOfWork(async (tx) => {
      const { showId } = await createPricedShow(tx, [900, 500]);
      return generateShowInventory(tx, showId);
    });

    expect(inserted).toBe(10);
    await expect(inventory()).resolves.toEqual([
      { price: 900, status: 'available', seats: 4 },
      { price: 500, status: 'available', seats: 6 },
    ]);
  });

  it('adds nothing and keeps the locked-in price when repeated', async () => {
    const { showId, sections } = await unitOfWork(async (tx) => {
      const fixture = await createPricedShow(tx, [900, 500]);
      await generateShowInventory(tx, fixture.showId);
      return fixture;
    });

    const inserted = await unitOfWork(async (tx) => {
      await createShowsRepository(tx).setPrice(showId, sections[0]!.id, 1200);
      return generateShowInventory(tx, showId);
    });

    expect(inserted).toBe(0);
    await expect(inventory()).resolves.toMatchObject([{ price: 900 }, { price: 500 }]);
  });

  it('rolls the whole show back when a section has no price', async () => {
    await expect(
      unitOfWork(async (tx) => {
        const { showId } = await createPricedShow(tx, [900]);
        return generateShowInventory(tx, showId);
      }),
    ).rejects.toThrow(/6 seats belong to a section without a price/);

    const { rows } = await database.pool.query(
      'select (select count(*) from shows)::int as shows, (select count(*) from show_seats)::int as seats',
    );
    expect(rows).toEqual([{ shows: 0, seats: 0 }]);
  });
});
