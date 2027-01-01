import type { DbExecutor } from '../../common/unit-of-work';

export interface SalesShowRow {
  startsAt: Date;
  eventId: string;
  eventTitle: string;
  venueName: string;
  bookings: number;
}

export interface SalesSectionRow {
  id: string;
  name: string;
  pricePaise: number;
  seats: number;
  sold: number;
  held: number;
  available: number;
  /** bigint: a large hall passes what a 32-bit integer holds. */
  revenuePaise: bigint;
}

/** Read-only aggregates over inventory and bookings. */
export function createSalesRepository(db: DbExecutor) {
  return {
    /** Undefined unless the show belongs to one of this organizer's events. */
    async findOwnShow(organizerId: string, showId: string): Promise<SalesShowRow | undefined> {
      const [row] = await db.$queryRaw<SalesShowRow[]>`
        select s.starts_at as "startsAt", e.id as "eventId", e.title as "eventTitle",
               v.name as "venueName",
               (select count(*) from bookings b
                where b.show_id = s.id and b.status = 'confirmed')::int as bookings
        from shows s
        join events e on e.id = s.event_id
        join venues v on v.id = s.venue_id
        where s.id = ${showId}::uuid and e.organizer_id = ${organizerId}::uuid`;
      return row;
    },

    /** One pass over the show's seats. An expired hold counts as available (I5). */
    sections(showId: string): Promise<SalesSectionRow[]> {
      return db.$queryRaw<SalesSectionRow[]>`
        select sc.id, sc.name, pt.price_paise as "pricePaise",
               count(*)::int as seats,
               count(*) filter (where ss.status = 'booked')::int as sold,
               count(*) filter (where ss.status = 'held' and ss.held_until >= now())::int as held,
               count(*) filter (where ss.status = 'available'
                 or (ss.status = 'held' and ss.held_until < now()))::int as available,
               coalesce(sum(bs.price_paise), 0)::bigint as "revenuePaise"
        from show_seats ss
        join seats se on se.id = ss.seat_id
        join sections sc on sc.id = se.section_id
        join price_tiers pt on pt.show_id = ss.show_id and pt.section_id = sc.id
        left join bookings b on b.id = ss.booking_id and b.status = 'confirmed'
        left join booking_seats bs on bs.booking_id = b.id and bs.seat_id = ss.seat_id
        where ss.show_id = ${showId}::uuid
        group by sc.id, pt.price_paise
        order by sc.position`;
    },
  };
}
