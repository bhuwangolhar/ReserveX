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
