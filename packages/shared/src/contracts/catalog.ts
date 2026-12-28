import { z } from 'zod';
import { EVENT_CATEGORIES, EVENT_STATUSES, SHOW_STATUSES } from './domain';

const category = z.enum(EVENT_CATEGORIES);
const city = z.string().trim().min(2).max(60);
const dateTime = z.iso.datetime({ offset: true });
const pricePaise = z.int().min(100).max(10_000_000);
const hasAKey = (value: object) => Object.keys(value).length > 0;

// ---- Public queries ----

export const eventListQuerySchema = z.object({
  search: z.string().trim().min(1).max(80).optional(),
  city: city.optional(),
  category: category.optional(),
  from: dateTime.optional(),
  cursor: z.string().min(1).max(300).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const pageQuerySchema = eventListQuerySchema.pick({ cursor: true, limit: true });

export const idParamsSchema = z.object({ id: z.uuid() });

// ---- Organizer input ----

const eventFields = {
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(1).max(5000),
  category,
  city,
  // https only: a "javascript:" or "data:" URL must never reach a page.
  posterUrl: z
    .url({ protocol: /^https$/ })
    .max(500)
    .nullable(),
};

export const createEventSchema = z
  .strictObject({ ...eventFields, posterUrl: eventFields.posterUrl.optional() })
  .meta({ id: 'CreateEventRequest' });

export const updateEventSchema = z
  .strictObject({
    ...eventFields,
    // Publishing is the only status change here. Cancelling involves refunds (Step 24).
    status: z.literal('published'),
  })
  .partial()
  .refine(hasAKey, 'Send at least one field')
  .meta({ id: 'UpdateEventRequest' });

const prices = z
  .array(z.strictObject({ sectionId: z.uuid(), pricePaise }))
  .min(1)
  .max(20);

export const createShowSchema = z
  .strictObject({
    venueId: z.uuid(),
    startsAt: dateTime,
    endsAt: dateTime,
    salesOpenAt: dateTime.optional(),
    prices,
  })
  .meta({ id: 'CreateShowRequest' });

export const updateShowSchema = z
  .strictObject({ startsAt: dateTime, endsAt: dateTime, salesOpenAt: dateTime, prices })
  .partial()
  .refine(hasAKey, 'Send at least one field')
  .meta({ id: 'UpdateShowRequest' });

// ---- Responses ----

const venueRef = z.object({ id: z.uuid(), name: z.string(), city: z.string() });

export const eventSummarySchema = z
  .object({
    id: z.uuid(),
    title: z.string(),
    category,
    city: z.string(),
    posterUrl: z.string().nullable(),
    nextShowAt: z.iso.datetime(),
    priceFromPaise: z.int(),
  })
  .meta({ id: 'EventSummary' });

export const eventListSchema = z
  .object({ items: z.array(eventSummarySchema), nextCursor: z.string().nullable() })
  .meta({ id: 'EventList' });

export const eventDetailSchema = z
  .object({
    id: z.uuid(),
    title: z.string(),
    description: z.string(),
    category,
    city: z.string(),
    posterUrl: z.string().nullable(),
    shows: z.array(
      z.object({
        id: z.uuid(),
        startsAt: z.iso.datetime(),
        endsAt: z.iso.datetime(),
        salesOpenAt: z.iso.datetime(),
        status: z.enum(SHOW_STATUSES),
        venue: venueRef,
        priceFromPaise: z.int(),
      }),
    ),
  })
  .meta({ id: 'EventDetail' });

export const showDetailSchema = z
  .object({
    id: z.uuid(),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    salesOpenAt: z.iso.datetime(),
    status: z.enum(SHOW_STATUSES),
    event: z.object({ id: z.uuid(), title: z.string(), category }),
    venue: venueRef.extend({ address: z.string() }),
    sections: z.array(
      z.object({ id: z.uuid(), name: z.string(), position: z.int(), pricePaise: z.int() }),
    ),
  })
  .meta({ id: 'ShowDetail' });

const organizerEventFields = {
  id: z.uuid(),
  title: z.string(),
  description: z.string(),
  category,
  city: z.string(),
  posterUrl: z.string().nullable(),
  status: z.enum(EVENT_STATUSES),
  createdAt: z.iso.datetime(),
};

export const organizerEventListSchema = z
  .object({
    items: z.array(z.object(organizerEventFields)),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'OrganizerEventList' });

export const organizerEventSchema = z
  .object({
    ...organizerEventFields,
    shows: z.array(
      z.object({
        id: z.uuid(),
        venueId: z.uuid(),
        startsAt: z.iso.datetime(),
        endsAt: z.iso.datetime(),
        salesOpenAt: z.iso.datetime(),
        status: z.enum(SHOW_STATUSES),
        seatCount: z.int(),
        prices: z.array(z.object({ sectionId: z.uuid(), pricePaise: z.int() })),
      }),
    ),
  })
  .meta({ id: 'OrganizerEvent' });

export const venueListSchema = z
  .object({
    items: z.array(
      venueRef.extend({
        address: z.string(),
        sections: z.array(
          z.object({ id: z.uuid(), name: z.string(), rows: z.int(), seatsPerRow: z.int() }),
        ),
      }),
    ),
  })
  .meta({ id: 'VenueList' });

export const createdEventSchema = z.object({ id: z.uuid() }).meta({ id: 'CreatedEvent' });
export const createdShowSchema = z
  .object({ id: z.uuid(), seatCount: z.int() })
  .meta({ id: 'CreatedShow' });

export type EventListQuery = z.output<typeof eventListQuerySchema>;
export type CreateEventInput = z.infer<typeof createEventSchema>;
export type UpdateEventInput = z.infer<typeof updateEventSchema>;
export type CreateShowInput = z.infer<typeof createShowSchema>;
export type UpdateShowInput = z.infer<typeof updateShowSchema>;
export type EventSummary = z.infer<typeof eventSummarySchema>;
export type EventList = z.infer<typeof eventListSchema>;
export type EventDetail = z.infer<typeof eventDetailSchema>;
export type ShowDetail = z.infer<typeof showDetailSchema>;
export type OrganizerEventList = z.infer<typeof organizerEventListSchema>;
export type OrganizerEvent = z.infer<typeof organizerEventSchema>;
export type VenueList = z.infer<typeof venueListSchema>;

// ---- Seat map ----

export const SEAT_AVAILABLE = 0;
export const SEAT_TAKEN = 1;

/**
 * One tuple per seat, because a venue can have thousands:
 * [seatId, index into sections, row label, seat number, x, y, SEAT_AVAILABLE | SEAT_TAKEN]
 */
export const seatTupleSchema = z.tuple([
  z.uuid(),
  z.int(),
  z.string(),
  z.int(),
  z.int(),
  z.int(),
  z.union([z.literal(SEAT_AVAILABLE), z.literal(SEAT_TAKEN)]),
]);

export const seatMapSchema = z
  .object({
    showId: z.uuid(),
    sections: z.array(
      z.object({ id: z.uuid(), name: z.string(), position: z.int(), pricePaise: z.int() }),
    ),
    seats: z.array(seatTupleSchema),
  })
  .meta({ id: 'SeatMap' });

export type SeatTuple = z.infer<typeof seatTupleSchema>;
export type SeatMap = z.infer<typeof seatMapSchema>;

// ---- Sales ----

const salesCounts = {
  seats: z.int(),
  sold: z.int(),
  held: z.int(),
  available: z.int(),
  /** Paid for confirmed bookings, at the price of the day. */
  revenuePaise: z.int(),
};

export const showSalesSchema = z
  .object({
    showId: z.uuid(),
    startsAt: z.iso.datetime(),
    event: z.object({ id: z.uuid(), title: z.string() }),
    venueName: z.string(),
    bookings: z.int(),
    totals: z.object(salesCounts),
    sections: z.array(
      z.object({ id: z.uuid(), name: z.string(), pricePaise: z.int(), ...salesCounts }),
    ),
  })
  .meta({ id: 'ShowSales' });

export type ShowSales = z.infer<typeof showSalesSchema>;
