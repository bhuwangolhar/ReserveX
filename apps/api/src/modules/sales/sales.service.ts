import type { ShowSales } from '@reservex/shared';
import { NotFoundError } from '../../common/errors/app-error';
import type { Database } from '../../db/client';
import { createSalesRepository } from './sales.repository';

export function createSalesService(db: Database) {
  const sales = createSalesRepository(db);

  return {
    async forShow(organizerId: string, showId: string): Promise<ShowSales> {
      const show = await sales.findOwnShow(organizerId, showId);
      // 404, not 403: an organizer must not learn which ids belong to others.
      if (!show) throw new NotFoundError('Show not found');
      const sections = (await sales.sections(showId)).map((row) => ({
        ...row,
        revenuePaise: Number(row.revenuePaise),
      }));
      const totals = { seats: 0, sold: 0, held: 0, available: 0, revenuePaise: 0 };
      for (const section of sections) {
        for (const key of Object.keys(totals) as (keyof typeof totals)[]) {
          totals[key] += section[key];
        }
      }
      return {
        showId,
        startsAt: show.startsAt.toISOString(),
        event: { id: show.eventId, title: show.eventTitle },
        venueName: show.venueName,
        bookings: show.bookings,
        totals,
        sections,
      };
    },
  };
}
