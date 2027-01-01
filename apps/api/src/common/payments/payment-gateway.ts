/** Port for the payment provider. All amounts are integer paise computed by the server. */
export interface CreateOrderInput {
  amountPaise: number;
  /** Our reference, e.g. the booking id. */
  receipt: string;
}

export interface PaymentOrder {
  providerOrderId: string;
  amountPaise: number;
  currency: 'INR';
}

export interface RefundInput {
  providerPaymentId: string;
  amountPaise: number;
  /** A retried call with the same key must not refund twice. */
  idempotencyKey: string;
}

export interface ProviderRefund {
  providerRefundId: string;
  status: 'pending' | 'processed' | 'failed';
}

export interface ProviderPayment {
  providerPaymentId: string;
  amountPaise: number;
  status: 'created' | 'authorized' | 'captured' | 'failed' | 'refunded';
  paidAt?: Date;
}

export interface PaymentSignature {
  providerOrderId: string;
  providerPaymentId: string;
  signature: string;
}

export interface PaymentGateway {
  readonly provider: 'fake' | 'razorpay';
  /** Safe to hand to the browser. Null when checkout needs none. */
  readonly publicKeyId: string | null;
  /** Fake provider only: stands in for the customer paying at checkout. */
  simulateCheckout?(providerOrderId: string): { providerPaymentId: string; signature: string };
  createOrder(input: CreateOrderInput): Promise<PaymentOrder>;
  refund(input: RefundInput): Promise<ProviderRefund>;
  /** Every payment attempted on an order. */
  fetchOrderPayments(providerOrderId: string): Promise<ProviderPayment[]>;
  /** The client callback after checkout (signed with the API key secret). */
  verifyPaymentSignature(input: PaymentSignature): boolean;
  /** A webhook delivery (signed with the webhook secret, over the exact raw bytes). */
  verifyWebhookSignature(rawBody: Buffer, signature: string): boolean;
}
