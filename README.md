# ReserveX

[![CI](https://github.com/bhuwangolhar/ReserveX/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/bhuwangolhar/ReserveX/actions/workflows/ci.yml)

> Event and show ticket booking with seat-level inventory, time-boxed seat holds, Razorpay (test mode) payments and QR check-in, built for correctness under concurrency.

**Status:** schema, demo data, authentication and catalog API in place. Booking features are being built. **Live demo and demo login:** _not available yet_

> Will be hosted on free tiers: the first request after an idle period can take about a minute while the server wakes. Details in [docs/deploy.md](docs/deploy.md).

## Stack

TypeScript, Express 5, Zod, PostgreSQL 18, Prisma 7, Redis, BullMQ, React, Vite, Tailwind CSS, Vitest, Docker.

## Run locally

Prerequisites: Docker Desktop and Node.js 26 (see `.nvmrc`).

```bash
git clone https://github.com/bhuwangolhar/ReserveX
cd ReserveX
cp .env.example .env
docker compose up --build
```

Then open <http://localhost:8080> (web) and <http://localhost:3000/api/health> (API). Mailpit shows local email at <http://localhost:8025>. On Windows PowerShell use `Copy-Item .env.example .env` instead of `cp`.

Everyday development uses less memory if only the database runs in Docker:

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
npm test
```

Tests run against a real Redis (database 1) and a real PostgreSQL database named `reservex_test`, created automatically.

## Authentication

Email and password (argon2id). A 15-minute JWT access token, and a rotating refresh token in an httpOnly, SameSite=Strict cookie. Reusing a spent refresh token ends that sign-in. Roles: customer, organizer, admin.

## Web app

Pages: `/` (events: search, city, category and date filters), `/events/:id`, `/shows/:id` (seat map), `/login`,
`/register`, `/account` and `/status`.

The access token is kept in memory only. After a reload the app gets a new one from the
refresh cookie; a Web Lock makes sure two tabs never refresh at the same time.

The seat map asks `GET /api/v1/shows/:id/seats` every 5 seconds. The answer is cached for 2 seconds
(events for 30), an unchanged map comes back as `304`, and a hold past its expiry shows as free.
`CACHE_ENABLED=false` turns the cache off.

## Seat holds

`POST /api/v1/shows/:id/holds` reserves up to 6 seats, all or none, for 10 minutes. A user has one
active hold per show. `GET` and `DELETE /api/v1/holds/:id` read and release it. How double booking
is prevented: [ADR-001](docs/decisions/ADR-001-seat-locking.md).

On a show page, pick up to six seats and hold them; a countdown shows the time left. Leaving the
page releases them.

A hold that runs out is free at once, because every query checks the time. A delayed job tidies it
up, and a sweeper runs every minute to catch whatever a lost job or a sleeping host missed. With
`RUN_WORKER_IN_API=true` or without Redis, both run inside the API; otherwise start
`npm run worker -w @reservex/api`.

`POST /bookings` turns a hold into a booking awaiting payment and opens a payment order. It and the
hold request need an `Idempotency-Key`, so a retry never books twice.

A payment is confirmed by the checkout callback (`POST /bookings/:id/payment/verify`), by the signed
webhook (`POST /webhooks/razorpay`) or by the reconcile job. All three end in one idempotent step, so
a payment is applied once. A payment that arrives after the seats were taken is refunded.
`PAYMENT_PROVIDER=fake` (default) needs no account; [docs/deploy.md](docs/deploy.md) covers Razorpay
test mode.

A confirmed booking gets one ticket per seat with a signed QR code (**My bookings** in the web app),
and an email with a link to it (locally in Mailpit).

Checkout: hold seats, then **Proceed to payment**. With the fake provider a demo window stands in
for Razorpay; with `PAYMENT_PROVIDER=razorpay` the test-mode Razorpay Checkout opens. The booking page
polls until the payment is confirmed or refunded.

Organizers get a **Dashboard**: draft an event, add shows with a price per section, publish, and see
seats sold and revenue per show. Show times are entered and shown in IST.

## API docs

Swagger UI is at `/api/docs` and the OpenAPI document at `/api/openapi.json`.

- Public: `GET /api/v1/events` (search, city, category, from; keyset pagination), `GET /api/v1/events/:id`, `GET /api/v1/shows/:id`
- Organizer: create, edit, publish and delete drafts under `/api/v1/organizer`; adding a show generates its seat inventory

## Database

`npm run db:seed` creates 3 venues, 10 events, 20 shows and the demo accounts (needs `SEED_ADMIN_PASSWORD`, see `.env.example`).

[Data model](docs/erd.md) · To change the schema, see [database conventions](docs/db-conventions.md).
