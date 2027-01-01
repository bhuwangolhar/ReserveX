import { verifyPaymentSchema, type VerifyPaymentInput } from '@reservex/shared';

const SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js';

interface CheckoutOptions {
  key: string;
  order_id: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  /** Seconds after which checkout closes itself. */
  timeout: number;
  prefill: { name?: string | undefined; email?: string | undefined };
  handler: (response: unknown) => void;
  modal: { ondismiss: () => void };
}

interface Checkout {
  open(): void;
  on(
    event: 'payment.failed',
    listener: (response: { error?: { description?: string } }) => void,
  ): void;
}

declare global {
  interface Window {
    Razorpay?: new (options: CheckoutOptions) => Checkout;
  }
}

let loading: Promise<void> | undefined;

/** Loaded only when someone pays. A failed load can be tried again. */
function loadScript(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.onload = () => {
      resolve();
    };
    script.onerror = () => {
      script.remove();
      loading = undefined;
      reject(new Error('Could not load the payment window. Check your connection.'));
    };
    document.head.append(script);
  });
  return loading;
}

export type CheckoutResult =
  | { kind: 'paid'; payment: VerifyPaymentInput }
  | { kind: 'dismissed'; failure: string | undefined };

/** Opens Razorpay Checkout. A failed attempt stays in its window, which offers a retry. */
export async function payWithRazorpay(
  options: Omit<CheckoutOptions, 'handler' | 'modal'>,
): Promise<CheckoutResult> {
  await loadScript();
  const Razorpay = window.Razorpay;
  if (!Razorpay) throw new Error('The payment window is not available.');

  return new Promise((resolve, reject) => {
    let failure: string | undefined;
    const checkout = new Razorpay({
      ...options,
      handler: (response) => {
        const payment = verifyPaymentSchema.safeParse(response);
        if (payment.success) resolve({ kind: 'paid', payment: payment.data });
        else reject(new Error('The payment window sent an unexpected answer.'));
      },
      modal: {
        ondismiss: () => {
          resolve({ kind: 'dismissed', failure });
        },
      },
    });
    checkout.on('payment.failed', (response) => {
      failure = response.error?.description;
    });
    checkout.open();
  });
}
