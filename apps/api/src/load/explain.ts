import type { Pool } from 'pg';
import type { DbExecutor } from '../common/unit-of-work';
import { Prisma } from '../generated/prisma/client';
import { createCatalogRepository } from '../modules/catalog';
import { createSeatHoldingRepository } from '../modules/inventory';
import type { LoadData } from './prepare';

/**
 * Takes the SQL out of a repository method without running it, so that the plan shown is for
 * exactly the statement the API sends.
 */
async function capture(run: (db: DbExecutor) => Promise<unknown>): Promise<Prisma.Sql> {
  let statement: Prisma.Sql | undefined;
  const recorder = {
    $queryRaw: (strings: TemplateStringsArray, ...values: unknown[]) => {
      // Flattens the fragments nested inside the template.
      statement = Prisma.sql(strings, ...values);
      return Promise.resolve([]);
    },
  };
  await run(recorder as unknown as DbExecutor);
  return statement!;
}

/** EXPLAIN (ANALYZE, BUFFERS) of the three queries the scenarios lean on. */
export async function explainKeyQueries(pool: Pool, data: LoadData): Promise<string> {
  const show = data.saleShows.at(-1)!;
  const holdId = crypto.randomUUID();
  const queries = [
    {
      title: 'Seat map of a 1,000 seat show',
      sql: await capture((db) => createCatalogRepository(db).listSeats(show.id)),
    },
    {
      title: 'Public event list',
      sql: await capture((db) => createCatalogRepository(db).listPublicEvents({ limit: 20 })),
    },
    {
      title: 'Claiming 4 seats for a hold',
      sql: await capture((db) =>
        createSeatHoldingRepository(db).claim(show.id, show.seatIds.slice(-4), holdId, 60),
      ),
    },
  ];

  const client = await pool.connect();
  try {
    const sections = [];
    for (const { title, sql } of queries) {
      // ANALYZE runs the statement, so whatever it changes is rolled back.
      await client.query('begin');
      await client.query(
        `insert into seat_holds (id, user_id, show_id, status, expires_at)
         select $1, id, $2, 'active', now() + interval '1 minute' from users
         where email = 'load-0@example.com'
           and not exists (select 1 from seat_holds where user_id = users.id and show_id = $2
                           and status = 'active')`,
        [holdId, show.id],
      );
      const { rows } = await client.query<{ 'QUERY PLAN': string }>(
        `explain (analyze, buffers) ${sql.text}`,
        sql.values,
      );
      await client.query('rollback');
      sections.push(
        `### ${title}\n\n\`\`\`text\n${rows.map((row) => row['QUERY PLAN']).join('\n')}\n\`\`\``,
      );
    }
    return sections.join('\n\n');
  } finally {
    client.release();
  }
}
