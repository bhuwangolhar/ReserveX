import { describe, expect, it } from 'vitest';
import { createPaymentGateway } from './create-payment-gateway';
import { hmacHex } from './signatures';

const body = Buffer.from('{}');
const none = {
  RAZORPAY_KEY_ID: undefined,
  RAZORPAY_KEY_SECRET: undefined,
  RAZORPAY_WEBHOOK_SECRET: undefined,
  RAZORPAY_WEBHOOK_SECRET_PREVIOUS: undefined,
  FAKE_GATEWAY_SECRET: undefined,
};

describe('createPaymentGateway', () => {
  it('gives a fake that nobody can sign for, unless a secret is configured', () => {
    const open = createPaymentGateway({ ...none, PAYMENT_PROVIDER: 'fake' });
    const scripted = createPaymentGateway({
      ...none,
      PAYMENT_PROVIDER: 'fake',
      FAKE_GATEWAY_SECRET: 'a-local-script-secret',
    });
    const signature = hmacHex('a-local-script-secret', body);

    expect(open.provider).toBe('fake');
    expect(open.verifyWebhookSignature(body, signature)).toBe(false);
    expect(scripted.verifyWebhookSignature(body, signature)).toBe(true);
  });

  it('wires every Razorpay setting through', () => {
    const gateway = createPaymentGateway({
      ...none,
      PAYMENT_PROVIDER: 'razorpay',
      RAZORPAY_KEY_ID: 'rzp_test_abc',
      RAZORPAY_KEY_SECRET: 'key-secret',
      RAZORPAY_WEBHOOK_SECRET: 'new-webhook-secret',
      RAZORPAY_WEBHOOK_SECRET_PREVIOUS: 'old-webhook-secret',
    });

    expect(gateway.publicKeyId).toBe('rzp_test_abc');
    for (const secret of ['new-webhook-secret', 'old-webhook-secret']) {
      expect(gateway.verifyWebhookSignature(body, hmacHex(secret, body))).toBe(true);
    }
  });
});
