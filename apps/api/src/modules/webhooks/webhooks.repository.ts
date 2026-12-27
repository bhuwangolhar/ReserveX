import type { PaymentProvider } from '@reservex/shared';
import type { DbExecutor } from '../../common/unit-of-work';
import type { StoredEvent } from './webhooks.schemas';

export function createWebhooksRepository(db: DbExecutor) {
  return {
    /** Stores the event once. True when an earlier delivery was already handled completely. */
    async record(event: {
      provider: PaymentProvider;
      providerEventId: string;
      type: string;
      payload: StoredEvent;
    }): Promise<boolean> {
      await db.paymentEvent.createMany({
        data: [{ ...event, payload: { ...event.payload } }],
        skipDuplicates: true,
      });
      const stored = await db.paymentEvent.findUniqueOrThrow({
        where: { providerEventId: event.providerEventId },
        select: { processedAt: true },
      });
      return stored.processedAt !== null;
    },

    async markProcessed(providerEventId: string): Promise<void> {
      await db.$executeRaw`
        update payment_events set processed_at = now()
        where provider_event_id = ${providerEventId} and processed_at is null`;
    },
  };
}
