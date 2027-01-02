import type { Hold } from '@reservex/shared';
import { ConflictError, NotFoundError, UnprocessableError } from '../../common/errors/app-error';
import { createUnitOfWork, type DbExecutor, type Transaction } from '../../common/unit-of-work';
import type { Database } from '../../db/client';
import { createSeatHoldingRepository } from '../inventory';
import { findSaleState } from '../shows';
import { holdAlreadyActive, salesNotOpen, seatsUnavailable, tooManyHolds } from './holds.errors';
import { createHoldsRepository, type HoldRow } from './holds.repository';

/** Under a rush, wait this long for a pooled connection rather than Prisma's 2 s. */
const TRANSACTION = { maxWait: 5_000, timeout: 10_000 };

async function toHold(db: DbExecutor, row: HoldRow): Promise<Hold> {
  const seats =
    row.status === 'active'
      ? await createSeatHoldingRepository(db).listHeld(row.showId, row.id)
      : [];
  return {
    id: row.id,
    showId: row.showId,
    status: row.status,
    expiresAt: row.expiresAt.toISOString(),
    serverTime: row.serverTime.toISOString(),
    seats: seats.map((seat) => ({
      seatId: seat.seat_id,
      sectionName: seat.section_name,
      rowLabel: seat.row_label,
      seatNumber: seat.seat_number,
      pricePaise: seat.price_paise,
    })),
    totalPaise: seats.reduce((sum, seat) => sum + seat.price_paise, 0),
  };
}

/** For a module that acts on a hold inside its own transaction. Locks the row until commit. */
export function lockOwnedHold(tx: Transaction, userId: string, holdId: string) {
  return createHoldsRepository(tx).lockOwned(userId, holdId);
}

/** Frees the seats of an active hold that the caller has locked. */
export async function releaseLockedHold(
  tx: Transaction,
  hold: { id: string; showId: string },
): Promise<void> {
  await createSeatHoldingRepository(tx).release(hold.showId, hold.id);
  await createHoldsRepository(tx).markReleased(hold.id);
}

/** For a cancelled show: its held seats go free. */
export async function releaseHoldsOfShows(tx: Transaction, showIds: string[]): Promise<void> {
  const holdIds = await createHoldsRepository(tx).releaseForShows(showIds);
  await createSeatHoldingRepository(tx).releaseHeld(holdIds);
}

/** The hold became a booking. */
export function convertHold(tx: Transaction, holdId: string): Promise<void> {
  return createHoldsRepository(tx).markConverted(holdId);
}

export function createHoldsService({
  db,
  ttlSeconds,
  maxActivePerUser,
  onSeatsChanged,
  onHeld,
  onRelease,
}: {
  db: Database;
  ttlSeconds: number;
  /** Across all shows. */
  maxActivePerUser: number;
  onSeatsChanged: (showId: string) => Promise<void>;
  /** Called once a new hold is committed. */
  onHeld: (hold: Hold) => void;
  /** Runs in the transaction that releases a hold. */
  onRelease?: ((tx: Transaction, holdId: string) => Promise<void>) | undefined;
}) {
  const unitOfWork = createUnitOfWork(db);

  return {
    /** All the seats or none of them: any failure rolls the whole transaction back. */
    async create(userId: string, showId: string, seatIds: string[]): Promise<Hold> {
      // Neither check locks anything, so neither needs the transaction.
      const sale = await findSaleState(db, showId);
      if (!sale) throw new NotFoundError('Show not found');
      if (!sale.isOpen) throw salesNotOpen(sale.salesOpenAt);
      // In a rush most requests name a seat that has already gone. One read turns them away
      // without a transaction, a user lock or a row written and rolled back.
      const taken = new Set(await createSeatHoldingRepository(db).listTaken(showId, seatIds));
      // A buyer with a hold of their own goes on, to be told that instead: the seats may be theirs.
      if (taken.size > 0 && !(await createHoldsRepository(db).findActiveId(userId, showId))) {
        throw seatsUnavailable(seatIds.filter((id) => taken.has(id)));
      }

      const hold = await unitOfWork(async (tx) => {
        const holds = createHoldsRepository(tx);
        await holds.lockUser(userId);
        await holds.expireStale(userId, showId);
        // Before the seats: show_seats.hold_id refers to it, and it settles "one per user".
        const row = await holds.insertActive(userId, showId, ttlSeconds);
        if (!row) throw holdAlreadyActive(await holds.findActiveId(userId, showId));
        // Counts the new row, and throwing rolls it back.
        if ((await holds.countActive(userId)) > maxActivePerUser) {
          throw tooManyHolds(maxActivePerUser);
        }

        const seats = createSeatHoldingRepository(tx);
        const claimed = new Set(await seats.claim(showId, seatIds, row.id, ttlSeconds));
        if (claimed.size !== seatIds.length) {
          if ((await seats.countInShow(showId, seatIds)) !== seatIds.length) {
            throw new UnprocessableError('Some seats are not part of this show');
          }
          throw seatsUnavailable(seatIds.filter((id) => !claimed.has(id)));
        }
        return toHold(tx, row);
      }, TRANSACTION);

      onHeld(hold);
      await onSeatsChanged(showId);
      return hold;
    },

    async get(userId: string, holdId: string): Promise<Hold> {
      const row = await createHoldsRepository(db).findOwned(userId, holdId);
      if (!row) throw new NotFoundError('Hold not found');
      return toHold(db, row);
    },

    /** Releasing twice, or after it ran out, succeeds: the seats are not held either way. */
    async release(userId: string, holdId: string): Promise<void> {
      const changedShow = await unitOfWork(async (tx) => {
        const holds = createHoldsRepository(tx);
        const hold = await holds.lockOwned(userId, holdId);
        if (!hold) throw new NotFoundError('Hold not found');
        if (hold.status === 'converted') {
          throw new ConflictError('These seats are already booked');
        }
        if (hold.status !== 'active') return undefined;

        await releaseLockedHold(tx, hold);
        await onRelease?.(tx, holdId);
        return hold.showId;
      }, TRANSACTION);

      if (changedShow) await onSeatsChanged(changedShow);
    },
  };
}
