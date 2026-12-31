# Architecture

One API, built as a modular monolith, with a React web app in front of it and PostgreSQL behind it.

## The parts

```mermaid
flowchart LR
  B[Browser]
  subgraph Vercel
    W[React app]
  end
  subgraph Render
    API[Express API]
    J[Job handlers]
  end
  DB[(Neon PostgreSQL 18)]
  KV[(Key Value: Redis protocol)]
  RZ[Razorpay test mode]

  B -->|loads| W
  B -->|/api/* rewritten by Vercel| API
  B -->|checkout window| RZ
  API --> DB
  API -->|cache, rate limits, new jobs| KV
  KV -->|due jobs| J
  J --> DB
  J -->|refunds, order checks| RZ
  API -->|orders| RZ
  RZ -->|signed webhooks| API
```

- **One origin.** The browser only talks to the web app's host for the API, so the refresh cookie is
  first-party.
- **Jobs.** On the free tier the job handlers run inside the API process (`RUN_WORKER_IN_API=true`).
  With Docker Compose they are a separate `worker` process from the same code.
- **Ports.** Payments and email sit behind interfaces with a fake implementation, used by tests, load
  tests and local development. The hosted demo does not send email.

## Inside the API

A request goes `routes → controller → service → repository → database`. Only repositories query the
database. A module uses another only through its `index.ts`, which ESLint enforces.

```mermaid
flowchart TD
  webhooks --> bookings
  admin --> bookings
  admin --> events
  admin --> holds
  admin --> shows
  bookings --> holds
  bookings --> inventory
  bookings --> shows
  bookings --> tickets
  holds --> inventory
  holds --> shows
  shows --> events
  shows --> inventory
  shows --> venues
```

`auth` (used by every module with protected routes, and itself using `users`), `catalog`, `sales`,
`health` and `system` are left out to keep the picture readable. Releasing a hold must also cancel
its booking, but `holds` does not import `bookings`: the app passes that step in when it wires the
modules.

## Hold, pay, confirm

```mermaid
sequenceDiagram
  autonumber
  actor U as Browser
  participant A as API
  participant D as PostgreSQL
  participant Q as Jobs and cache
  participant R as Razorpay

  U->>A: POST /shows/:id/holds (Idempotency-Key)
  A->>D: claim the key, check sales are open
  A->>D: transaction: add hold, lock free seats (SKIP LOCKED), mark held
  alt every seat was free
    A->>Q: schedule expiry, drop cached seat map
    A-->>U: 201 hold with expiresAt and serverTime
  else any seat was taken
    A-->>U: 409 SEATS_UNAVAILABLE, nothing held
  end

  U->>A: POST /bookings (Idempotency-Key, holdId)
  A->>D: transaction: lock hold, add pending_payment booking
  A->>R: create order (outside the transaction)
  A->>D: store the order
  A-->>U: 201 booking with order id

  U->>R: pay in Razorpay Checkout

  par the browser reports
    U->>A: POST /bookings/:id/payment/verify
    A->>A: check signature (API key secret)
    A->>D: finalizeBooking
  and Razorpay reports
    R->>A: POST /webhooks/razorpay
    A->>A: check signature (webhook secret)
    A->>D: record the event id
    A->>D: finalizeBooking
  end

  Note over A,D: finalizeBooking locks show, hold and booking. The first call books the seats and issues tickets, later calls change nothing.
  A->>Q: queue ticket email, drop cached seat map
  U->>A: GET /bookings/:id until it is settled
  A-->>U: confirmed
```

If neither report arrives, the reconcile job asks Razorpay about open orders and calls the same
`finalizeBooking`.

## Booking states

```mermaid
stateDiagram-v2
  [*] --> pending_payment : booking created
  pending_payment --> confirmed : paid in time, seats booked
  pending_payment --> failed : no order, paid too late, or seats gone
  pending_payment --> cancelled : hold released or show cancelled
  pending_payment --> expired : grace period over
  expired --> confirmed : late report of a payment made in time
  expired --> failed : payment made too late, or seats gone
  confirmed --> cancelled : customer, admin or event cancellation
  cancelled --> refunded : refund processed
  failed --> refunded : refund processed
```

- **Grace period:** hold expiry plus 15 minutes (`grace_until`).
- A booking past `grace_until` is shown as `expired` even before the sweeper has written it.
- `cancelled` and `expired` can end without any payment. `refunded` is only reached after Razorpay
  says the money went back.
- A payment for a `cancelled` booking is refunded. See
  [ADR-002](decisions/ADR-002-late-payments.md).

## Background jobs

| Job                 | When                       | Does                                                                                |
| ------------------- | -------------------------- | ----------------------------------------------------------------------------------- |
| Hold expiry         | when a hold ends           | frees that hold's seats                                                             |
| Sweeper             | every 60 s                 | frees missed holds, expires unpaid bookings, sends waiting refunds and missed email |
| Refund              | after a refund is recorded | asks the gateway to refund                                                          |
| Ticket email        | after confirmation         | sends the link to the tickets                                                       |
| Reconcile           | at start and every 10 min  | finds payments whose reports were missed                                            |
| Idempotency cleanup | daily                      | deletes expired keys                                                                |

Every job can run twice without harm. What happens without Redis is in
[ADR-004](decisions/ADR-004-redis-role.md).
