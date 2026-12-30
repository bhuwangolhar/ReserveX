import { z } from 'zod';
import type { PaymentGateway } from './payment-gateway';
import { hmacHex, sameSignature } from './signatures';

const TIMEOUT_MS = 10_000;

export interface RazorpayOptions {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  /** The one being replaced: Razorpay signs retries of older events with it. */
  previousWebhookSecret?: string | undefined;
  /** Tests replace the network. */
  fetchFn?: typeof fetch;
}

const orderResponse = z.object({
  id: z.string().min(1),
  amount: z.number().int(),
  currency: z.literal('INR'),
});
const refundResponse = z.object({
  id: z.string().min(1),
  status: z.enum(['pending', 'processed', 'failed']),
});
const orderPaymentsResponse = z.object({
  items: z.array(
    z.object({
      id: z.string().min(1),
      amount: z.number().int(),
      status: z.enum(['created', 'authorized', 'captured', 'failed', 'refunded']),
      created_at: z.number().int().positive().optional(),
    }),
  ),
});
const errorResponse = z.object({ error: z.object({ code: z.string() }) });

/** The Razorpay REST API over fetch: three calls and two signatures need no SDK. */
export function createRazorpayGateway({
  keyId,
  keySecret,
  webhookSecret,
  previousWebhookSecret,
  fetchFn = fetch,
}: RazorpayOptions): PaymentGateway {
  const authorization = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;

  async function call<T>(
    schema: z.ZodType<T>,
    path: string,
    { body, headers }: { body?: object; headers?: Record<string, string> } = {},
  ): Promise<T> {
    const response = await fetchFn(`https://api.razorpay.com/v1${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: authorization,
        ...(body && { 'Content-Type': 'application/json' }),
        ...headers,
      },
      ...(body && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      // Only the error code: descriptions may repeat what we sent.
      const parsed = errorResponse.safeParse(await response.json().catch(() => undefined));
      const code = parsed.success ? ` ${parsed.data.error.code}` : '';
      throw new Error(`Razorpay request failed: ${response.status}${code}`);
    }
    return schema.parse(await response.json());
  }

  return {
    provider: 'razorpay',
    publicKeyId: keyId,

    async createOrder({ amountPaise, receipt }) {
      const order = await call(orderResponse, '/orders', {
        body: { amount: amountPaise, currency: 'INR', receipt },
      });
      if (order.amount !== amountPaise) throw new Error('Razorpay order has the wrong amount');
      return { providerOrderId: order.id, amountPaise: order.amount, currency: order.currency };
    },

    async refund({ providerPaymentId, amountPaise, idempotencyKey }) {
      const refund = await call(
        refundResponse,
        `/payments/${encodeURIComponent(providerPaymentId)}/refund`,
        { body: { amount: amountPaise }, headers: { 'X-Refund-Idempotency': idempotencyKey } },
      );
      return { providerRefundId: refund.id, status: refund.status };
    },

    async fetchOrderPayments(providerOrderId) {
      const { items } = await call(
        orderPaymentsResponse,
        `/orders/${encodeURIComponent(providerOrderId)}/payments`,
      );
      return items.map((item) => ({
        providerPaymentId: item.id,
        amountPaise: item.amount,
        status: item.status,
        ...(item.created_at && { paidAt: new Date(item.created_at * 1000) }),
      }));
    },

    verifyPaymentSignature: ({ providerOrderId, providerPaymentId, signature }) =>
      sameSignature(hmacHex(keySecret, `${providerOrderId}|${providerPaymentId}`), signature),
    verifyWebhookSignature: (rawBody, signature) =>
      [webhookSecret, previousWebhookSecret].some(
        (secret) => secret !== undefined && sameSignature(hmacHex(secret, rawBody), signature),
      ),
  };
}
