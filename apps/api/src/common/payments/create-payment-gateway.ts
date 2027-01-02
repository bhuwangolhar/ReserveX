import type { Env } from '../../config/env';
import { createFakePaymentGateway } from './fake-payment-gateway';
import type { PaymentGateway } from './payment-gateway';
import { createRazorpayGateway } from './razorpay-gateway';

type GatewayEnv = Pick<
  Env,
  | 'PAYMENT_PROVIDER'
  | 'RAZORPAY_KEY_ID'
  | 'RAZORPAY_KEY_SECRET'
  | 'RAZORPAY_WEBHOOK_SECRET'
  | 'RAZORPAY_WEBHOOK_SECRET_PREVIOUS'
  | 'FAKE_GATEWAY_SECRET'
>;

export function createPaymentGateway(env: GatewayEnv): PaymentGateway {
  if (env.PAYMENT_PROVIDER === 'razorpay') {
    // parseEnv requires all three with this provider.
    return createRazorpayGateway({
      keyId: env.RAZORPAY_KEY_ID!,
      keySecret: env.RAZORPAY_KEY_SECRET!,
      webhookSecret: env.RAZORPAY_WEBHOOK_SECRET!,
      previousWebhookSecret: env.RAZORPAY_WEBHOOK_SECRET_PREVIOUS,
    });
  }
  const secret = env.FAKE_GATEWAY_SECRET;
  return createFakePaymentGateway(secret ? { keySecret: secret, webhookSecret: secret } : {});
}
