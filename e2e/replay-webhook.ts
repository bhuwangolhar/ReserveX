/**
 * For the demo video and for seeing idempotency yourself: books one seat on the app running on this
 * machine, then reports the same payment three times. `npm run demo:webhook`.
 */
import { createHmac, randomUUID } from 'node:crypto';

const API_URL = process.env['DEMO_API_URL'] ?? 'http://localhost:3000';
const SECRET = process.env['FAKE_GATEWAY_SECRET'];
const EVENT = 'Monsoon Beats Festival';
const SEAT_AVAILABLE = 0;

if (!['localhost', '127.0.0.1'].includes(new URL(API_URL).hostname)) {
  throw new Error('DEMO_API_URL must be a local address');
}
if (!SECRET) {
  throw new Error('Set FAKE_GATEWAY_SECRET in .env and restart the API (see docs/demo-script.md)');
}

const print = (line: string) => process.stdout.write(`${line}\n`);

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_URL}/api/v1${path}`, init);
  const text = await res.text();
  if (!res.ok) throw new Error(`${path} answered ${String(res.status)}: ${text}`);
  return JSON.parse(text) as T;
}

const post = (body: object, headers: Record<string, string> = {}): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

const { accessToken } = await call<{ accessToken: string }>(
  '/auth/login',
  post({ email: 'customer@example.com', password: 'demo-password-123' }),
);
const auth = { Authorization: `Bearer ${accessToken}` };
const once = () => ({ ...auth, 'Idempotency-Key': randomUUID() });

const events = await call<{ items: { id: string }[] }>(
  `/events?search=${encodeURIComponent(EVENT)}`,
);
const eventId = events.items[0]?.id;
if (!eventId) throw new Error('No demo data: run `npm run db:seed`');
const { shows } = await call<{ shows: { id: string }[] }>(`/events/${eventId}`);
const showId = shows[0]!.id;
const { seats } = await call<{ seats: [string, ...number[]][] }>(`/shows/${showId}/seats`);
const free = seats.find((seat) => seat.at(-1) === SEAT_AVAILABLE);
if (!free) throw new Error('No free seat left: run `npm run db:reset-demo`');

const hold = await call<{ id: string }>(
  `/shows/${showId}/holds`,
  post({ seatIds: [free[0]] }, once()),
);
const booking = await call<{ id: string; totalPaise: number; payment: { orderId: string } }>(
  '/bookings',
  post({ holdId: hold.id }, once()),
);
print(`Booking ${booking.id} is waiting for payment.`);

const body = JSON.stringify({
  event: 'payment.captured',
  payload: {
    payment: {
      entity: {
        id: `pay_demo_${randomUUID()}`,
        order_id: booking.payment.orderId,
        amount: booking.totalPaise,
        created_at: Math.floor(Date.now() / 1000),
      },
    },
  },
});
const signature = createHmac('sha256', SECRET).update(body).digest('hex');

async function deliver(label: string, deliveryId: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/v1/webhooks/razorpay`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Razorpay-Signature': signature,
      'X-Razorpay-Event-Id': deliveryId,
    },
    body,
  });
  print(`${label}: HTTP ${String(res.status)}`);
  if (!res.ok) throw new Error('The webhook was rejected: is the secret the same as the API’s?');
}

const first = `evt_demo_${randomUUID()}`;
await deliver('Delivery 1', first);
await deliver('Delivery 2, the same event again', first);
await deliver('Delivery 3, the same payment as a new event', `evt_demo_${randomUUID()}`);

const after = await call<{ status: string }>(`/bookings/${booking.id}`, { headers: auth });
const tickets = await call<{ tickets: unknown[] }>(`/bookings/${booking.id}/tickets`, {
  headers: auth,
});
print(`Booking status: ${after.status}. Tickets: ${String(tickets.tickets.length)} for 1 seat.`);
if (after.status !== 'confirmed' || tickets.tickets.length !== 1) process.exitCode = 1;
