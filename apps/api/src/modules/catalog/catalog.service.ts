import type {
  EventDetail,
  EventList,
  EventListQuery,
  OrganizerEvent,
  OrganizerEventList,
  ShowDetail,
  VenueList,
} from '@reservex/shared';
import { NotFoundError } from '../../common/errors/app-error';
import { decodeCursor, toPage } from '../../common/pagination';
import type { CatalogRepository, OrganizerEventRow, PublicShowRow } from './catalog.repository';

const iso = (date: Date) => date.toISOString();

type ShowTimesRow = Pick<
  PublicShowRow,
  'id' | 'starts_at' | 'ends_at' | 'sales_open_at' | 'status'
>;

const toShowTimes = (row: ShowTimesRow) => ({
  id: row.id,
  startsAt: iso(row.starts_at),
  endsAt: iso(row.ends_at),
  salesOpenAt: iso(row.sales_open_at),
  status: row.status,
});

const toOrganizerEvent = (row: OrganizerEventRow) => ({
  id: row.id,
  title: row.title,
  description: row.description,
  category: row.category,
  city: row.city,
  posterUrl: row.poster_url,
  status: row.status,
  createdAt: iso(row.created_at),
});

export function createCatalogService(repository: CatalogRepository) {
  return {
    async listEvents({ cursor, ...filters }: EventListQuery): Promise<EventList> {
      const rows = await repository.listPublicEvents({
        ...filters,
        after: cursor ? decodeCursor(cursor) : undefined,
      });
      const { items, nextCursor } = toPage(rows, filters.limit);
      return {
        nextCursor,
        items: items.map((row) => ({
          id: row.id,
          title: row.title,
          category: row.category,
          city: row.city,
          posterUrl: row.poster_url,
          nextShowAt: iso(row.next_show_at),
          priceFromPaise: row.price_from_paise,
        })),
      };
    },

    async getEvent(id: string): Promise<EventDetail> {
      const event = await repository.findPublicEvent(id);
      if (!event) throw new NotFoundError('Event not found');
      const shows = await repository.listPublicShows(id);
      return {
        ...event,
        shows: shows.map((row) => ({
          ...toShowTimes(row),
          venue: { id: row.venue_id, name: row.venue_name, city: row.venue_city },
          priceFromPaise: row.price_from_paise,
        })),
      };
    },

    async getShow(id: string): Promise<ShowDetail> {
      const row = await repository.findPublicShow(id);
      if (!row) throw new NotFoundError('Show not found');
      const prices = await repository.listShowPrices([id]);
      return {
        ...toShowTimes(row),
        event: { id: row.event_id, title: row.event_title, category: row.event_category },
        venue: {
          id: row.venue_id,
          name: row.venue_name,
          city: row.venue_city,
          address: row.venue_address,
        },
        sections: prices.map(({ section, pricePaise }) => ({ ...section, pricePaise })),
      };
    },

    async listOrganizerEvents(
      organizerId: string,
      { cursor, limit }: { cursor?: string | undefined; limit: number },
    ): Promise<OrganizerEventList> {
      const after = cursor ? decodeCursor(cursor) : undefined;
      const rows = await repository.listOrganizerEvents(organizerId, after, limit);
      const { items, nextCursor } = toPage(rows, limit);
      return { items: items.map(toOrganizerEvent), nextCursor };
    },

    async getOrganizerEvent(organizerId: string, id: string): Promise<OrganizerEvent> {
      const event = await repository.findOrganizerEvent(organizerId, id);
      if (!event) throw new NotFoundError('Event not found');
      const shows = await repository.listOrganizerShows(id);
      const prices = await repository.listShowPrices(shows.map((show) => show.id));
      return {
        ...toOrganizerEvent(event),
        shows: shows.map((row) => ({
          ...toShowTimes(row),
          venueId: row.venue_id,
          seatCount: row.seat_count,
          prices: prices
            .filter((price) => price.showId === row.id)
            .map(({ section, pricePaise }) => ({ sectionId: section.id, pricePaise })),
        })),
      };
    },

    async listVenues(): Promise<VenueList> {
      const venues = await repository.listVenues();
      return {
        items: venues.map(({ sections, ...venue }) => ({
          ...venue,
          sections: sections.map(({ rowCount, ...section }) => ({ ...section, rows: rowCount })),
        })),
      };
    },
  };
}
