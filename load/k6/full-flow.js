// Scenario C: hold, book, then the provider's webhook confirms. Arrivals are at a fixed rate, so
// that a slow API shows up as latency instead of as fewer requests.
import { check } from 'k6';
import crypto from 'k6/crypto';
import {
  DURATION,
  conflicts,
  data,
  idempotencyKey,
  perName,
  pick,
  sample,
  send,
  summaryTrendStats,
  userToken,
} from './lib.js';

export { handleSummary } from './lib.js';

export const options = {
  scenarios: {
    flow: {
      executor: 'constant-arrival-rate',
      rate: Number(__ENV.RATE || 20),
      timeUnit: '1s',
      duration: DURATION,
      preAllocatedVUs: 100,
      maxVUs: 500,
    },
  },
  summaryTrendStats,
  thresholds: perName(['hold', 'booking', 'webhook', 'status']),
};

export default function () {
  const token = userToken();
  const show = pick(data.saleShows);
  const held = send('POST', `/shows/${show.id}/holds`, {
    token,
    name: 'hold',
    body: { seatIds: sample(show.seatIds, 2) },
    headers: { 'Idempotency-Key': idempotencyKey('hold') },
  });
  if (held.status === 409) {
    conflicts.add(1);
    return;
  }
  if (!check(held, { 'hold 201': (r) => r.status === 201 })) return;

  const booked = send('POST', '/bookings', {
    token,
    name: 'booking',
    body: { holdId: held.json('id') },
    headers: { 'Idempotency-Key': idempotencyKey('booking') },
  });
  if (!check(booked, { 'booking 201': (r) => r.status === 201 })) return;

  // What the fake gateway would send, signed with the secret the API was given.
  const body = JSON.stringify({
    event: 'payment.captured',
    payload: {
      payment: {
        entity: {
          id: `pay_${idempotencyKey('payment')}`,
          order_id: booked.json('payment.orderId'),
          amount: booked.json('totalPaise'),
          created_at: Math.floor(Date.now() / 1000),
        },
      },
    },
  });
  const delivered = send('POST', '/webhooks/razorpay', {
    name: 'webhook',
    body,
    headers: {
      'X-Razorpay-Signature': crypto.hmac('sha256', __ENV.GATEWAY_SECRET, body, 'hex'),
      'X-Razorpay-Event-Id': `evt_${idempotencyKey('event')}`,
    },
  });
  check(delivered, { 'webhook 200': (r) => r.status === 200 });

  check(send('GET', `/bookings/${booked.json('id')}`, { token, name: 'status' }), {
    confirmed: (r) => r.json('status') === 'confirmed',
  });
}
