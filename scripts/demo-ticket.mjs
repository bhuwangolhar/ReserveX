// Local demo until checkout exists (Step 21): books two seats and pays with the fake gateway.
// Run with the API up: node --env-file=.env scripts/demo-ticket.mjs
/* global fetch */
import { createHmac, randomUUID } from 'node:crypto';
import process from 'node:process';

const api = `http://localhost:${process.env.PORT || 3000}/api/v1`;
const secret = process.env.FAKE_GATEWAY_SECRET;
if (!secret) throw new Error('Set FAKE_GATEWAY_SECRET (16+ characters) in .env, restart the API.');

let token;
async function call(path, body) {
  const response = await fetch(`${api}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': randomUUID(),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body && JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(`${path}: ${response.status} ${data.error?.code}`);
  return data;
}

/** The first show that is selling and has two free seats. */
async function findSeats() {
  for (const { id } of (await call('/events')).items) {
    for (const show of (await call(`/events/${id}`)).shows) {
      const map = await call(`/shows/${show.id}/seats`);
      const free = map.seats.filter((seat) => seat[6] === 0).slice(-2);
      if (free.length === 2 && show.status === 'on_sale') {
        return { showId: show.id, seatIds: free.map((seat) => seat[0]) };
      }
    }
  }
  throw new Error('No show on sale with two free seats. Run: npm run db:seed');
}

const session = await call('/auth/login', {
  email: 'customer@example.com',
  password: 'demo-password-123',
});
token = session.accessToken;

const { showId, seatIds } = await findSeats();
const hold = await call(`/shows/${showId}/holds`, { seatIds });
const booking = await call('/bookings', { holdId: hold.id });
const orderId = booking.payment.orderId;
const paymentId = `pay_demo_${randomUUID()}`;
const paid = await call(`/bookings/${booking.id}/payment/verify`, {
  razorpay_order_id: orderId,
  razorpay_payment_id: paymentId,
  razorpay_signature: createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex'),
});

process.stdout.write(
  `Booking ${paid.status}: ${process.env.WEB_URL || 'http://localhost:5173'}/bookings/${paid.id}/tickets\n`,
);
