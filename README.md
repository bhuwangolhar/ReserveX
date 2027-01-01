# ReserveX

[![CI](https://github.com/bhuwangolhar/ReserveX/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/bhuwangolhar/ReserveX/actions/workflows/ci.yml)

> Mobile-first event ticket booking: pick seats on a live map, hold them, pay in Razorpay test mode and get QR tickets. Built for correctness when many people want the same seat.

**Built with** TypeScript, Express, React, PostgreSQL, Prisma, Redis and BullMQ.

**Live demo:** <https://reservex.bhuvangolhar.space>

| Demo account | Email                   | Password            |
| ------------ | ----------------------- | ------------------- |
| Customer     | `customer@example.com`  | `demo-password-123` |
| Organizer    | `organizer@example.com` | `demo-password-123` |

The sign-in page also has a **Continue as demo customer** button. No real money moves: at payment choose UPI and enter `success@razorpay`.

**Free hosting:** the server is kept awake Monday to Saturday, about 10:00 to 17:00 IST. At other times the first request can take about a minute while it wakes up. All demo data is reset every night.

## Screenshots

Buying a ticket on a phone:

<img src="docs/screenshots/booking.gif" width="240" alt="Recording of picking seats, paying and getting the ticket">

| Events                                                                                       | Event                                                                         | Seat map                                                                                     |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| <img src="docs/screenshots/events.png" width="240" alt="Event list with search and filters"> | <img src="docs/screenshots/event.png" width="240" alt="Event with its shows"> | <img src="docs/screenshots/seat-map.png" width="240" alt="Seat map with two seats selected"> |

| Checkout                                                                              | Ticket                                                                          | My bookings                                                                  |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| <img src="docs/screenshots/checkout.png" width="240" alt="Checkout with a countdown"> | <img src="docs/screenshots/ticket.png" width="240" alt="Ticket with a QR code"> | <img src="docs/screenshots/bookings.png" width="240" alt="List of bookings"> |

| Organizer sales                                                                  | Door check-in                                                                              |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| <img src="docs/screenshots/sales.png" width="240" alt="Sales summary of a show"> | <img src="docs/screenshots/check-in.png" width="240" alt="Check-in screen for door staff"> |

To retake the pictures, run the app locally and then `npm run screenshots`.

## What this project demonstrates

- **No double booking.** Seats are claimed in one transaction with `FOR UPDATE SKIP LOCKED`; a test sends 50 parallel requests for the same seats and expects one winner ([ADR-001](docs/decisions/ADR-001-seat-locking.md)).
- **Safe retries.** Holds and bookings take an `Idempotency-Key`, and a payment is applied once whether the checkout callback, the webhook or a reconcile job reports it ([ADR-003](docs/decisions/ADR-003-idempotency.md)).
- **Money always lands somewhere.** A payment that is too late, has lost its seats or is a second charge is refunded ([ADR-002](docs/decisions/ADR-002-late-payments.md)).
- **Postgres is the source of truth.** An expired hold is free at once; Redis only carries jobs and caches.
- **Tested end to end.** Integration tests use a real PostgreSQL, and a browser test buys a ticket.

## Features

- Browse published events with search, city, category and date filters (keyset pagination).
- Seat map that refreshes every 5 seconds (2 s Redis cache, `ETag` and `304`).
- Up to 6 seats held for 10 minutes with a countdown, released when you leave.
- Razorpay Checkout in test mode, or a built-in fake gateway that needs no account.
- One signed QR ticket per seat, **My bookings**, and an email with a link (Mailpit locally).
- Cancel until 24 hours before the show for a full refund; an admin can refund a booking or cancel an event.
- Organizer dashboard: create and publish events, add shows with section prices, see sales.
- Door check-in with the phone camera or a typed code; each ticket is admitted once.
- Built for phones: one tab stop for the seat map with arrow keys, page titles and focus that follow navigation, loading, empty and error states.
- Email and password sign-in (argon2id, 15-minute access token, rotating refresh cookie).

## Architecture

```mermaid
flowchart LR
  B[Browser] -->|one origin| V[Vercel: React app]
  V -->|/api/*| A[Render: Express API and jobs]
  A --> P[(Neon PostgreSQL 18)]
  A --> K[(Render Key Value: BullMQ, cache)]
  A -->|orders, refunds| R[Razorpay test mode]
  R -->|signed webhooks| A
```

A modular monolith: `routes → controller → service → repository → database`, and a module is imported only through its `index.ts`.

[Architecture](docs/architecture.md) has the module graph, the hold → pay → confirm sequence and the booking state machine.

## Stack

TypeScript (strict), Node.js 26, Express 5, Zod, PostgreSQL 18, Prisma 7 with raw SQL for locking, Redis, BullMQ, React, TanStack Query, Tailwind CSS, Vitest, Playwright, Docker, GitHub Actions.

## Key decisions

- [ADR-001: seat locking](docs/decisions/ADR-001-seat-locking.md)
- [ADR-002: late, repeated and extra payments](docs/decisions/ADR-002-late-payments.md)
- [ADR-003: idempotent holds and bookings](docs/decisions/ADR-003-idempotency.md)
- [ADR-004: what Redis is for](docs/decisions/ADR-004-redis-role.md)
- [Database conventions](docs/db-conventions.md) and [data model](docs/erd.md)
- [Deployment, backups and rollback](docs/deploy.md)

## Run locally

Prerequisites: Docker Desktop and Node.js 26 (see `.nvmrc`).

```bash
git clone https://github.com/bhuwangolhar/ReserveX
cd ReserveX
cp .env.example .env
docker compose up --build
```

Then open <http://localhost:8080>; Mailpit is at <http://localhost:8025>. On Windows PowerShell use `Copy-Item .env.example .env`. To add the demo data, run `npm ci` and `npm run db:seed`.

For everyday development only the backing services run in Docker:

```bash
docker compose up -d --wait postgres redis mailpit
npm ci
npm run db:migrate
npm run db:seed
npm run dev -w apps/api
npm run worker -w apps/api    # second terminal, runs background jobs
npm run dev -w apps/web      # third terminal, http://localhost:5173
```

Stop the compose `api` container first if you run the API on your machine; both use port 3000.

## Tests

```bash
docker compose up -d --wait postgres redis mailpit
npm test                              # unit and integration tests
npm run test:coverage                 # the API again, failing below the coverage floors
npx playwright install chromium       # once
npm run test:e2e                      # browse, hold, pay, ticket
```

CI fails if coverage of holds, bookings or payments drops below the floors in `apps/api/vitest.config.ts`; `apps/api/coverage/index.html` shows the uncovered lines. Races are tested in one forced order each (`modules/holds/concurrency.test.ts`): a lock is taken from outside and released once the code is queued behind it. There are no sleeps to tune and CI does not retry failed tests.

Integration tests use a database named `reservex_test`. The browser test uses your local database from `.env`, adds the demo data and one booking, and refuses to run against a hosted one.

### Abuse controls

Sliding-window limits, counted in Redis, and in the API process while Redis is away. Register and
login are limited per IP address; holds, bookings, payments and check-in per signed-in user. A user
can have three unpaid holds at once. None of this protects a seat: PostgreSQL does that.

### Concurrency proof

`npm run stress` sends random, deliberately badly timed requests from many users at once (double
clicks, racing payment reports, late and repeated webhooks, double scans, an event cancelled midway)
against a throwaway database. While it runs, `apps/api/src/stress/invariants.ts` checks in SQL that
no seat is sold twice, every confirmed booking has its seats and tickets, and every captured rupee
either bought seats or has a refund. CI does a small run. `npm run check:invariants` runs the same
checks on the database in `DATABASE_URL`.

### Load tests

`npm run load` needs Docker and [k6](https://grafana.com/docs/k6/latest/). It starts a separate,
empty stack, runs browsing, a contested show and the full booking flow, checks the invariants after
each, and writes the figures, the bottlenecks they point at, `pg_stat_statements` and query plans to
`docs/load-tests/baseline.md`. The Docker memory limits apply; k6 runs on the host.
`--label` names the report, `--pool` sets the connections per process, and `npm run load:compare`
builds the table under Measured results. What was optimised, and what was left alone, is in
[docs/performance.md](docs/performance.md).

### Security

Signed webhooks with a replay window, signed QR tickets, idempotency keys, server-side prices and
logs without personal data. Each protection and its test: [docs/security.md](docs/security.md).

## API docs

Swagger UI is at `/api/docs` and the OpenAPI document at `/api/openapi.json`.

## Measured results

<!-- prettier-ignore-start -->
<!-- load-results -->

None yet. `npm run load:compare` writes them here from the reports in `docs/load-tests`.

<!-- /load-results -->
<!-- prettier-ignore-end -->

## Known limitations

- Refunds are for the whole booking only.
- Everyone using the demo customer shares one account, so also its rate limits and hold cap.
- Login attempts are limited per IP address, not per account: there is no account lockout.
- Check-in needs a connection, and a scan whose reply is lost shows as already used when repeated.
- Demo data, including accounts and bookings made by visitors, is deleted and seeded again every night.
- Free hosting sleeps when idle, and ticket email is not sent there.
