import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { PaymentGateway, ProviderRefund } from './payment-gateway';

export interface FakeGatewayOptions {
  /** Random by default, so nobody can forge a payment against a public demo. */
  keySecret?: string;
  webhookSecret?: string;
}

function hmac(secret: string, data: string | Buffer): string {
  return createHmac('sha256', secret).update(data).digest('hex');
}

function sameSignature(expected: string, actual: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(actual);
  return a.length === b.length && timingSafeEqual(a, b);
}

function assertPaise(amountPaise: number): void {
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw new Error('amountPaise must be a positive integer');
  }
}

export function createFakePaymentGateway({
  keySecret = randomBytes(32).toString('hex'),
  webhookSecret = randomBytes(32).toString('hex'),
}: FakeGatewayOptions = {}) {
  const refunds = new Map<string, ProviderRefund>();
  let failNext = false;

  function maybeFail(): void {
    if (!failNext) return;
    failNext = false;
    throw new Error('Fake gateway failure');
  }

  const signPayment = (providerOrderId: string, providerPaymentId: string): string =>
    hmac(keySecret, `${providerOrderId}|${providerPaymentId}`);
  const signWebhook = (rawBody: Buffer): string => hmac(webhookSecret, rawBody);

  return {
    provider: 'fake',

    async createOrder({ amountPaise }) {
      await Promise.resolve();
      maybeFail();
      assertPaise(amountPaise);
      return { providerOrderId: `order_fake_${randomUUID()}`, amountPaise, currency: 'INR' };
    },

    async refund({ amountPaise, idempotencyKey }) {
      await Promise.resolve();
      maybeFail();
      assertPaise(amountPaise);
      const existing = refunds.get(idempotencyKey);
      if (existing) return existing;
      const refund: ProviderRefund = {
        providerRefundId: `rfnd_fake_${randomUUID()}`,
        status: 'pending',
      };
      refunds.set(idempotencyKey, refund);
      return refund;
    },

    verifyPaymentSignature: ({ providerOrderId, providerPaymentId, signature }) =>
      sameSignature(signPayment(providerOrderId, providerPaymentId), signature),
    verifyWebhookSignature: (rawBody, signature) => sameSignature(signWebhook(rawBody), signature),

    // Test controls.
    signPayment,
    signWebhook,
    failNextCall: () => {
      failNext = true;
    },
  } satisfies PaymentGateway & Record<string, unknown>;
}
