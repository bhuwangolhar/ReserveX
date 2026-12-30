import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createRazorpayGateway } from './razorpay-gateway';

function setup(body: unknown, status = 200) {
  const fetchFn = vi.fn<typeof fetch>(() =>
    Promise.resolve(new Response(JSON.stringify(body), { status })),
  );
  const gateway = createRazorpayGateway({
    keyId: 'rzp_test_key',
    keySecret: 'key-secret',
    webhookSecret: 'hook-secret',
    fetchFn,
  });
  const sent = () => {
    const [url, init] = fetchFn.mock.calls[0]!;
    return { url, ...init, body: init?.body as string | undefined };
  };
  return { gateway, sent };
}

const sign = (secret: string, data: string) =>
  createHmac('sha256', secret).update(data).digest('hex');

describe('razorpay gateway', () => {
  it('creates an order in paise with basic auth', async () => {
    const { gateway, sent } = setup({ id: 'order_1', amount: 50_000, currency: 'INR' });
    await expect(gateway.createOrder({ amountPaise: 50_000, receipt: 'r-1' })).resolves.toEqual({
      providerOrderId: 'order_1',
      amountPaise: 50_000,
      currency: 'INR',
    });
    expect(sent().url).toBe('https://api.razorpay.com/v1/orders');
    expect(sent().method).toBe('POST');
    expect(JSON.parse(sent().body!)).toEqual({ amount: 50_000, currency: 'INR', receipt: 'r-1' });
    expect(sent().headers).toMatchObject({
      Authorization: `Basic ${Buffer.from('rzp_test_key:key-secret').toString('base64')}`,
    });
  });

  it('refunds with the idempotency header', async () => {
    const { gateway, sent } = setup({ id: 'rfnd_1', status: 'pending' });
    await gateway.refund({
      providerPaymentId: 'pay_1',
      amountPaise: 100,
      idempotencyKey: 'refund-abc123',
    });
    expect(sent().url).toBe('https://api.razorpay.com/v1/payments/pay_1/refund');
    expect(sent().headers).toMatchObject({ 'X-Refund-Idempotency': 'refund-abc123' });
  });

  it('lists the payments of an order', async () => {
    const { gateway, sent } = setup({
      items: [{ id: 'pay_1', amount: 100, status: 'captured', email: 'someone@example.com' }],
    });
    await expect(gateway.fetchOrderPayments('order_1')).resolves.toEqual([
      { providerPaymentId: 'pay_1', amountPaise: 100, status: 'captured' },
    ]);
    expect(sent().method).toBe('GET');
  });

  it('fails with the status and error code, without secrets or descriptions', async () => {
    const { gateway } = setup(
      { error: { code: 'BAD_REQUEST_ERROR', description: 'private detail' } },
      400,
    );
    await expect(gateway.createOrder({ amountPaise: 100, receipt: 'r' })).rejects.toThrow(
      /^Razorpay request failed: 400 BAD_REQUEST_ERROR$/,
    );
  });

  it('checks each signature with its own secret', () => {
    const { gateway } = setup({});
    const ids = { providerOrderId: 'order_1', providerPaymentId: 'pay_1' };
    const body = Buffer.from('{"event":"x"}');
    expect(
      gateway.verifyPaymentSignature({ ...ids, signature: sign('key-secret', 'order_1|pay_1') }),
    ).toBe(true);
    expect(
      gateway.verifyPaymentSignature({ ...ids, signature: sign('hook-secret', 'order_1|pay_1') }),
    ).toBe(false);
    expect(gateway.verifyWebhookSignature(body, sign('hook-secret', body.toString()))).toBe(true);
    expect(gateway.verifyWebhookSignature(body, sign('key-secret', body.toString()))).toBe(false);
    expect(gateway.verifyWebhookSignature(body, 'short')).toBe(false);
  });

  it('accepts the previous webhook secret only while it is configured', () => {
    const body = Buffer.from('{"event":"x"}');
    const rotating = createRazorpayGateway({
      keyId: 'rzp_test_key',
      keySecret: 'key-secret',
      webhookSecret: 'new-secret',
      previousWebhookSecret: 'old-secret',
    });

    for (const secret of ['new-secret', 'old-secret']) {
      expect(rotating.verifyWebhookSignature(body, sign(secret, body.toString()))).toBe(true);
    }
    expect(rotating.verifyWebhookSignature(body, sign('other', body.toString()))).toBe(false);
    expect(
      setup({}).gateway.verifyWebhookSignature(body, sign('old-secret', body.toString())),
    ).toBe(false);
  });
});
