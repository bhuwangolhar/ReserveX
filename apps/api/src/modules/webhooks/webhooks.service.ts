import type { Logger } from 'pino';
import type { PaymentGateway } from '../../common/payments/payment-gateway';
import type { Database } from '../../db/client';
import type { PaymentsService } from '../bookings';
import { invalidWebhook, invalidWebhookSignature, staleWebhook } from './webhooks.errors';
import { createWebhooksRepository } from './webhooks.repository';
import { webhookBodySchema, type WebhookBody } from './webhooks.schemas';

/**
 * Razorpay retries for 24 hours and can replay on request for 7 days. Anything older than that was
 * not sent by Razorpay now, whatever its signature says.
 */
const MAX_EVENT_AGE_MS = 8 * 24 * 3_600_000;

export interface Delivery {
  rawBody: unknown;
  signature: string | undefined;
  eventId: string | undefined;
}

function parse(rawBody: Buffer): WebhookBody {
  try {
    return webhookBodySchema.parse(JSON.parse(rawBody.toString('utf8')));
  } catch {
    throw invalidWebhook();
  }
}

export function createWebhooksService({
  db,
  gateway,
  logger,
  payments,
}: {
  db: Database;
  gateway: PaymentGateway;
  logger: Logger;
  payments: PaymentsService;
}) {
  const events = createWebhooksRepository(db);

  /** Events arrive in any order and more than once; each handler tolerates both. */
  async function apply({ event, payload }: WebhookBody): Promise<void> {
    const payment = payload.payment?.entity;
    const refund = payload.refund?.entity;
    switch (event) {
      case 'payment.captured':
      case 'order.paid':
        if (!payment?.order_id) return;
        return payments.finalize({
          providerOrderId: payment.order_id,
          providerPaymentId: payment.id,
          amountPaise: payment.amount,
          paidAt: payment.created_at ? new Date(payment.created_at * 1000) : undefined,
        });
      case 'payment.failed':
        if (!payment?.order_id) return;
        return payments.recordFailedAttempt(
          payment.order_id,
          (payment.error_reason ?? payment.error_code ?? 'payment_failed').slice(0, 100),
        );
      case 'refund.processed':
      case 'refund.failed':
        if (!refund) return;
        return payments.recordRefundResult(
          { providerRefundId: refund.id, providerPaymentId: refund.payment_id },
          event === 'refund.processed' ? 'processed' : 'failed',
        );
      default:
        logger.debug({ event }, 'Webhook event ignored');
    }
  }

  return {
    async receive({ rawBody, signature, eventId }: Delivery): Promise<void> {
      // The signature first: nothing unverified is parsed or stored.
      if (
        !Buffer.isBuffer(rawBody) ||
        !signature ||
        !gateway.verifyWebhookSignature(rawBody, signature)
      ) {
        throw invalidWebhookSignature();
      }
      if (!eventId || eventId.length > 200) throw invalidWebhook();
      const body = parse(rawBody);
      if (body.created_at && Date.now() - body.created_at * 1000 > MAX_EVENT_AGE_MS) {
        logger.warn({ event: body.event }, 'Refused an old webhook event');
        throw staleWebhook();
      }
      const payment = body.payload.payment?.entity;

      const handled = await events.record({
        provider: gateway.provider,
        providerEventId: eventId,
        type: body.event,
        payload: {
          paymentId: payment?.id,
          orderId: payment?.order_id,
          refundId: body.payload.refund?.entity.id,
          amountPaise: payment?.amount,
        },
      });
      if (handled) return;
      // A failure here answers 500, so the provider delivers again.
      await apply(body);
      await events.markProcessed(eventId);
    },
  };
}
