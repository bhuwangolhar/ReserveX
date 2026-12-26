import { ConflictError } from '../../common/errors/app-error';
import type { Transaction } from '../../common/unit-of-work';
import { createInventoryRepository } from './inventory.repository';

/**
 * Call in the transaction that creates the show and its price tiers, so that a section without a
 * price rolls everything back instead of leaving seats that can never be sold.
 */
export async function generateShowInventory(tx: Transaction, showId: string): Promise<number> {
  const repository = createInventoryRepository(tx);
  const inserted = await repository.insertForShow(showId);
  const missing = await repository.countSeatsWithoutInventory(showId);
  if (missing > 0) {
    throw new Error(`Show ${showId}: ${missing} seats belong to a section without a price`);
  }
  return inserted;
}

const CLAIMED = 'Some seats of this show are held or booked';

/** Applies current prices, and fails if any seat is held or booked. */
export async function repriceUnclaimedShow(tx: Transaction, showId: string): Promise<void> {
  const repository = createInventoryRepository(tx);
  const repriced = await repository.repriceUnclaimed(showId);
  if (repriced !== (await repository.countForShow(showId))) throw new ConflictError(CLAIMED);
}

/** Removes a show's inventory, and fails if any seat is held or booked. */
export async function removeUnclaimedShow(tx: Transaction, showId: string): Promise<void> {
  const repository = createInventoryRepository(tx);
  await repository.deleteUnclaimed(showId);
  if ((await repository.countForShow(showId)) > 0) throw new ConflictError(CLAIMED);
}
