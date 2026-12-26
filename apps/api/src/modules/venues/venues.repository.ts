import type { DbExecutor } from '../../common/unit-of-work';
import type { Prisma } from '../../generated/prisma/client';

export interface NewVenue {
  id: string;
  name: string;
  city: string;
  address: string;
}

export type NewSection = Omit<Prisma.SectionCreateManyInput, 'id' | 'createdAt' | 'updatedAt'>;
export type NewSeat = Omit<Prisma.SeatCreateManyInput, 'id' | 'createdAt' | 'updatedAt'>;

export function createVenuesRepository(db: DbExecutor) {
  return {
    /** The layout is written once: the seats are built from it. */
    upsertVenue(venue: NewVenue, layout: Prisma.InputJsonValue): Promise<{ id: string }> {
      const { id, ...details } = venue;
      return db.venue.upsert({
        where: { id },
        create: { id, ...details, layout },
        update: details,
        select: { id: true },
      });
    },

    async findWithSections(id: string) {
      const row = await db.venue.findUnique({
        where: { id },
        select: { city: true, sections: { select: { id: true } } },
      });
      return row ?? undefined;
    },

    ensureSection(section: NewSection): Promise<{ id: string }> {
      const { venueId, position } = section;
      return db.section.upsert({
        where: { venueId_position: { venueId, position } },
        create: section,
        update: {},
        select: { id: true },
      });
    },

    async addMissingSeats(seats: NewSeat[]): Promise<void> {
      await db.seat.createMany({ data: seats, skipDuplicates: true });
    },
  };
}
