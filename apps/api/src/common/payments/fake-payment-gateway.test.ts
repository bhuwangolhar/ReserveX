import { describe, expect, it } from 'vitest';
import { createFakePaymentGateway } from './fake-payment-gateway';

describe('fake payment gateway', () => {
  const gateway = createFakePaymentGateway();

  it('creates a unique order for the given amount', async () => {
    const [a, b] = await Promise.all([
      gateway.createOrder({ amountPaise: 25_000, receipt: 'b1' }),
      gateway.createOrder({ amountPaise: 25_000, receipt: 'b1' }),
    ]);
    expect(a).toMatchObject({ amountPaise: 25_000, currency: 'INR' });
    expect(a.providerOrderId).not.toBe(b.providerOrderId);
  });

  it.each([0, -1, 10.5])('rejects the amount %s', async (amountPaise) => {
    await expect(gateway.createOrder({ amountPaise, receipt: 'b' })).rejects.toThrow(/integer/);
  });

  it('refunds once per idempotency key', async () => {
    const input = { providerPaymentId: 'pay_1', amountPaise: 100, idempotencyKey: 'r1' };
    expect(await gateway.refund(input)).toEqual(await gateway.refund(input));
  });

  it('accepts only its own payment signature', () => {
    const payment = { providerOrderId: 'order_1', providerPaymentId: 'pay_1' };
    const signature = gateway.signPayment('order_1', 'pay_1');
    expect(gateway.verifyPaymentSignature({ ...payment, signature })).toBe(true);
    expect(
      gateway.verifyPaymentSignature({ ...payment, providerPaymentId: 'pay_2', signature }),
    ).toBe(false);
    expect(createFakePaymentGateway().verifyPaymentSignature({ ...payment, signature })).toBe(
      false,
    );
  });

  it('detects a changed webhook body or a forged signature', () => {
    const body = Buffer.from('{"event":"payment.captured"}');
    const signature = gateway.signWebhook(body);
    expect(gateway.verifyWebhookSignature(body, signature)).toBe(true);
    expect(gateway.verifyWebhookSignature(Buffer.from('{}'), signature)).toBe(false);
    expect(gateway.verifyWebhookSignature(body, 'forged')).toBe(false);
  });

  it('can simulate one failing call', async () => {
    gateway.failNextCall();
    const input = { amountPaise: 100, receipt: 'b' };
    await expect(gateway.createOrder(input)).rejects.toThrow('Fake gateway failure');
    await expect(gateway.createOrder(input)).resolves.toBeDefined();
  });
});
