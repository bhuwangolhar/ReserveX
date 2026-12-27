import { randomUUID } from 'node:crypto';
import type { CreateShowInput, UpdateShowInput } from '@reservex/shared';
import { ConflictError, NotFoundError, UnprocessableError } from '../../common/errors/app-error';
import { createUnitOfWork, type Transaction } from '../../common/unit-of-work';
import type { Database } from '../../db/client';
import { lockOwnedEvent } from '../events';
import { generateShowInventory, removeUnclaimedShow, repriceUnclaimedShow } from '../inventory';
import { createVenuesRepository } from '../venues';
import { createShowsRepository, type ShowTimes } from './shows.repository';

type Prices = CreateShowInput['prices'];

const MAX_SHOW_MS = 24 * 3_600_000;

function checkTimes({ startsAt, endsAt, salesOpenAt }: ShowTimes, now: Date): void {
  if (startsAt <= now) throw new UnprocessableError('The show must start in the future');
  const length = endsAt.getTime() - startsAt.getTime();
  if (length <= 0 || length > MAX_SHOW_MS) {
    throw new UnprocessableError('The show must end after it starts, within 24 hours');
  }
  if (salesOpenAt > startsAt) {
    throw new UnprocessableError('Sales must open before the show starts');
  }
}

async function findVenue(tx: Transaction, venueId: string) {
  const venue = await createVenuesRepository(tx).findWithSections(venueId);
  if (!venue) throw new UnprocessableError('Unknown venue');
  return venue;
}

/** Exactly one price for every section of the venue, and none for any other. */
function checkPrices(prices: Prices, sections: { id: string }[]): void {
  const priced = new Set(prices.map((price) => price.sectionId));
  const complete =
    priced.size === prices.length &&
    priced.size === sections.length &&
    sections.every((section) => priced.has(section.id));
  if (!complete) {
    throw new UnprocessableError('Give exactly one price for each section of the venue');
  }
}

async function savePrices(tx: Transaction, showId: string, prices: Prices): Promise<void> {
  const shows = createShowsRepository(tx);
  for (const { sectionId, pricePaise } of prices) {
    await shows.setPrice(showId, sectionId, pricePaise);
  }
}

/** Finds the show, then locks its event, which also proves the caller owns it. */
async function lockOwnedShow(tx: Transaction, organizerId: string, showId: string) {
  const shows = createShowsRepository(tx);
  const found = await shows.findById(showId);
  if (!found) throw new NotFoundError('Show not found');
  const event = await lockOwnedEvent(tx, organizerId, found.eventId).catch((error: unknown) => {
    throw error instanceof NotFoundError ? new NotFoundError('Show not found') : error;
  });
  // Read again: it may have changed while we waited for the lock.
  const show = await shows.findById(showId);
  if (!show) throw new NotFoundError('Show not found');
  return { event, show };
}

export function createShowsService(db: Database, onShowChanged: (showId: string) => Promise<void>) {
  const unitOfWork = createUnitOfWork(db);

  return {
    /** The show, its prices and every seat of its inventory, or nothing. */
    async create(organizerId: string, eventId: string, input: CreateShowInput) {
      const created = await unitOfWork(async (tx) => {
        const event = await lockOwnedEvent(tx, organizerId, eventId);
        if (event.status === 'cancelled') throw new ConflictError('The event is cancelled');

        const venue = await findVenue(tx, input.venueId);
        if (venue.city.toLowerCase() !== event.city.toLowerCase()) {
          throw new UnprocessableError('The venue is not in the city of the event');
        }
        checkPrices(input.prices, venue.sections);

        const shows = createShowsRepository(tx);
        const now = await shows.currentTime();
        const times = {
          startsAt: new Date(input.startsAt),
          endsAt: new Date(input.endsAt),
          salesOpenAt: input.salesOpenAt ? new Date(input.salesOpenAt) : now,
        };
        checkTimes(times, now);

        const id = randomUUID();
        await shows.create({ id, eventId, venueId: input.venueId, status: 'scheduled', ...times });
        await savePrices(tx, id, input.prices);
        const seatCount = await generateShowInventory(tx, id);
        return { id, seatCount };
      });
      await onShowChanged(created.id);
      return created;
    },

    /** Allowed only while no seat is held or booked. */
    async update(organizerId: string, showId: string, changes: UpdateShowInput): Promise<void> {
      await unitOfWork(async (tx) => {
        const { show } = await lockOwnedShow(tx, organizerId, showId);
        const shows = createShowsRepository(tx);
        const now = await shows.currentTime();
        if (show.startsAt <= now) throw new ConflictError('The show has already started');
        if (show.status === 'cancelled') throw new ConflictError('The show is cancelled');

        const times = {
          startsAt: changes.startsAt ? new Date(changes.startsAt) : show.startsAt,
          endsAt: changes.endsAt ? new Date(changes.endsAt) : show.endsAt,
          salesOpenAt: changes.salesOpenAt ? new Date(changes.salesOpenAt) : show.salesOpenAt,
        };
        checkTimes(times, now);
        await shows.reschedule(showId, times);

        if (changes.prices) {
          const venue = await findVenue(tx, show.venueId);
          checkPrices(changes.prices, venue.sections);
          await savePrices(tx, showId, changes.prices);
        }
        // Also the guard: it throws, and everything above rolls back, if a seat is claimed.
        await repriceUnclaimedShow(tx, showId);
      });
      await onShowChanged(showId);
    },

    async remove(organizerId: string, showId: string): Promise<void> {
      await unitOfWork(async (tx) => {
        const { event } = await lockOwnedShow(tx, organizerId, showId);
        if (event.status !== 'draft') {
          throw new ConflictError('Only shows of a draft event can be deleted');
        }
        await removeUnclaimedShow(tx, showId);
        await createShowsRepository(tx).delete(showId);
      });
      await onShowChanged(showId);
    },
  };
}
