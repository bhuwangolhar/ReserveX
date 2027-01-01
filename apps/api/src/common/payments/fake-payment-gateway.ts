import { randomBytes, randomUUID } from 'node:crypto';
import type { PaymentGateway, ProviderPayment, ProviderRefund } from './payment-gateway';
import { hmacHex, sameSignature } from './signatures';

export interface FakeGatewayOptions {
  /** Random by default, so nobody can forge a payment against a public demo. */
  keySecret?: string;
  webhookSecret?: string;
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
  const payments = new Map<string, ProviderPayment[]>();
  let failNext = false;

  function maybeFail(): void {
    if (!failNext) return;
    failNext = false;
    throw new Error('Fake gateway failure');
  }

  const signPayment = (providerOrderId: string, providerPaymentId: string): string =>
    hmacHex(keySecret, `${providerOrderId}|${providerPaymentId}`);
  const signWebhook = (rawBody: Buffer): string => hmacHex(webhookSecret, rawBody);

  return {
    provider: 'fake',
    publicKeyId: null,

    simulateCheckout(providerOrderId) {
      const providerPaymentId = `pay_fake_${randomUUID()}`;
      return { providerPaymentId, signature: signPayment(providerOrderId, providerPaymentId) };
    },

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

    async fetchOrderPayments(providerOrderId) {
      await Promise.resolve();
      maybeFail();
      return payments.get(providerOrderId) ?? [];
    },

    verifyPaymentSignature: ({ providerOrderId, providerPaymentId, signature }) =>
      sameSignature(signPayment(providerOrderId, providerPaymentId), signature),
    verifyWebhookSignature: (rawBody, signature) => sameSignature(signWebhook(rawBody), signature),

    // Test controls.
    signPayment,
    signWebhook,
    /** As if the customer had paid. */
    capture: (
      providerOrderId: string,
      providerPaymentId: string,
      amountPaise: number,
      paidAt = new Date(),
    ) => {
      payments.set(providerOrderId, [
        ...(payments.get(providerOrderId) ?? []),
        { providerPaymentId, amountPaise, status: 'captured', paidAt },
      ]);
    },
    failNextCall: () => {
      failNext = true;
    },
  } satisfies PaymentGateway & Record<string, unknown>;
}
