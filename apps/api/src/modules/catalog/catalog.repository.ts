import type { EventCategory, EventStatus, ShowStatus } from '@reservex/shared';
import type { Cursor } from '../../common/pagination';
import type { DbExecutor } from '../../common/unit-of-work';
import { Prisma } from '../../generated/prisma/client';

/*
 * The read model. It joins tables that other modules own, and never writes.
 * Every filter fragment is a tagged template, so all values stay parameters.
 */

export interface EventFilters {
  search?: string | undefined;
  city?: string | undefined;
  category?: EventCategory | undefined;
  from?: string | undefined;
  after?: Cursor | undefined;
  limit: number;
}

export interface EventSummaryRow {
  id: string;
  title: string;
  category: EventCategory;
  city: string;
  poster_url: string | null;
  next_show_at: Date;
  cursorTime: string;
  price_from_paise: number;
}

export interface PublicShowRow {
  id: string;
  starts_at: Date;
  ends_at: Date;
  sales_open_at: Date;
  status: ShowStatus;
  venue_id: string;
  venue_name: string;
  venue_city: string;
  price_from_paise: number;
}

export interface ShowRow extends Omit<PublicShowRow, 'price_from_paise'> {
  venue_address: string;
  event_id: string;
  event_title: string;
  event_category: EventCategory;
}

export interface SeatRow {
  id: string;
  section_id: string;
  row_label: string;
  seat_number: number;
  x: number;
  y: number;
  taken: boolean;
}

interface PriceRow {
  show_id: string;
  price_paise: number;
  section_id: string;
  name: string;
  position: number;
}

export interface OrganizerEventRow {
  id: string;
  title: string;
  description: string;
  category: EventCategory;
  city: string;
  poster_url: string | null;
  status: EventStatus;
  created_at: Date;
  cursorTime: string;
}

export interface OrganizerShowRow {
  id: string;
  venue_id: string;
  starts_at: Date;
  ends_at: Date;
  sales_open_at: Date;
  status: ShowStatus;
  seat_count: number;
}

/** A show goes on sale by the clock, without any job having to rewrite its row. */
const effectiveStatus = Prisma.sql`
  case when s.status in ('scheduled', 'on_sale')
       then case when s.sales_open_at <= now() then 'on_sale' else 'scheduled' end
       else s.status end`;

/** Full microsecond precision: a JavaScript Date would drop digits and repeat rows. */
const cursorTime = (column: Prisma.Sql) =>
  Prisma.sql`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

const escapeLike = (value: string) => value.replace(/[\\%_]/g, '\\$&');

export function createCatalogRepository(db: DbExecutor) {
  return {
    /** Ordered by each event's next show, then id. */
    listPublicEvents({ search, city, category, from, after, limit }: EventFilters) {
      const where = [Prisma.sql`e.status = 'published'`];
      if (search) where.push(Prisma.sql`e.title ilike ${`%${escapeLike(search)}%`}`);
      if (city) where.push(Prisma.sql`lower(e.city) = lower(${city})`);
      if (category) where.push(Prisma.sql`e.category = ${category}`);
      const having = after
        ? Prisma.sql`having (min(s.starts_at), e.id) > (${after.t}::timestamptz, ${after.id}::uuid)`
        : Prisma.empty;

      return db.$queryRaw<EventSummaryRow[]>`
        select e.id, e.title, e.category, e.city, e.poster_url,
               min(s.starts_at) as next_show_at,
               ${cursorTime(Prisma.sql`min(s.starts_at)`)} as "cursorTime",
               min(pt.price_paise) as price_from_paise
        from events e
        join shows s on s.event_id = e.id
          and s.status in ('scheduled', 'on_sale', 'sold_out')
          and s.starts_at > greatest(now(), ${from ?? null}::timestamptz)
        join price_tiers pt on pt.show_id = s.id
        where ${Prisma.join(where, ' and ')}
        group by e.id
        ${having}
        order by min(s.starts_at), e.id
        limit ${limit + 1}`;
    },

    async findPublicEvent(id: string) {
      const row = await db.event.findFirst({
        where: { id, status: 'published' },
        select: {
          id: true,
          title: true,
          description: true,
          category: true,
          city: true,
          posterUrl: true,
        },
      });
      return row ? { ...row, category: row.category as EventCategory } : undefined;
    },

    listPublicShows(eventId: string) {
      return db.$queryRaw<PublicShowRow[]>`
        select s.id, s.starts_at, s.ends_at, s.sales_open_at, ${effectiveStatus} as status,
               v.id as venue_id, v.name as venue_name, v.city as venue_city,
               min(pt.price_paise) as price_from_paise
        from shows s
        join venues v on v.id = s.venue_id
        join price_tiers pt on pt.show_id = s.id
        where s.event_id = ${eventId}::uuid
          and s.status in ('scheduled', 'on_sale', 'sold_out') and s.starts_at > now()
        group by s.id, v.id
        order by s.starts_at, s.id`;
    },

    async findPublicShow(id: string): Promise<ShowRow | undefined> {
      const [row] = await db.$queryRaw<ShowRow[]>`
        select s.id, s.starts_at, s.ends_at, s.sales_open_at, ${effectiveStatus} as status,
               v.id as venue_id, v.name as venue_name, v.city as venue_city,
               v.address as venue_address,
               e.id as event_id, e.title as event_title, e.category as event_category
        from shows s
        join events e on e.id = s.event_id and e.status = 'published'
        join venues v on v.id = s.venue_id
        where s.id = ${id}::uuid
          and s.status in ('scheduled', 'on_sale', 'sold_out') and s.starts_at > now()`;
      return row;
    },

    /**
     * Ordered the way a hall is read: by section, row, then seat. A hold past its time counts as
     * available even if nothing has released it yet (I5).
     */
    listSeats(showId: string) {
      return db.$queryRaw<SeatRow[]>`
        select se.id, se.section_id, se.row_label, se.seat_number, se.x, se.y,
               (ss.status <> 'available'
                 and not (ss.status = 'held' and ss.held_until < now())) as taken
        from show_seats ss
        join seats se on se.id = ss.seat_id
        where ss.show_id = ${showId}::uuid
        order by se.y, se.x`;
    },

    /** One join. Through the ORM's relation this took two round trips. */
    async listShowPrices(showIds: string[]) {
      const rows = await db.$queryRaw<PriceRow[]>`
        select pt.show_id, pt.price_paise, sc.id as section_id, sc.name, sc.position
        from price_tiers pt
        join sections sc on sc.id = pt.section_id
        where pt.show_id = any(${showIds}::uuid[])
        order by sc.position`;
      return rows.map((row) => ({
        showId: row.show_id,
        pricePaise: row.price_paise,
        section: { id: row.section_id, name: row.name, position: row.position },
      }));
    },

    listOrganizerEvents(organizerId: string, after: Cursor | undefined, limit: number) {
      const position = after
        ? Prisma.sql`and (e.created_at, e.id) < (${after.t}::timestamptz, ${after.id}::uuid)`
        : Prisma.empty;
      return db.$queryRaw<OrganizerEventRow[]>`
        select e.id, e.title, e.description, e.category, e.city, e.poster_url, e.status,
               e.created_at, ${cursorTime(Prisma.sql`e.created_at`)} as "cursorTime"
        from events e
        where e.organizer_id = ${organizerId}::uuid ${position}
        order by e.created_at desc, e.id desc
        limit ${limit + 1}`;
    },

    /** Ownership is part of the query: another organizer's event simply does not exist. */
    async findOrganizerEvent(organizerId: string, id: string) {
      const [row] = await db.$queryRaw<OrganizerEventRow[]>`
        select e.id, e.title, e.description, e.category, e.city, e.poster_url, e.status,
               e.created_at, ${cursorTime(Prisma.sql`e.created_at`)} as "cursorTime"
        from events e
        where e.id = ${id}::uuid and e.organizer_id = ${organizerId}::uuid`;
      return row;
    },

    listOrganizerShows(eventId: string) {
      return db.$queryRaw<OrganizerShowRow[]>`
        select s.id, s.venue_id, s.starts_at, s.ends_at, s.sales_open_at,
               ${effectiveStatus} as status,
               (select count(*) from show_seats ss where ss.show_id = s.id)::int as seat_count
        from shows s
        where s.event_id = ${eventId}::uuid
        order by s.starts_at, s.id`;
    },

    listVenues() {
      return db.venue.findMany({
        orderBy: [{ city: 'asc' }, { name: 'asc' }],
        select: {
          id: true,
          name: true,
          city: true,
          address: true,
          sections: {
            orderBy: { position: 'asc' },
            select: { id: true, name: true, rowCount: true, seatsPerRow: true },
          },
        },
      });
    },
  };
}

export type CatalogRepository = ReturnType<typeof createCatalogRepository>;
