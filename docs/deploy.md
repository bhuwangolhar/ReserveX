# Deployment (free tier)

```mermaid
flowchart LR
  B[Browser] -->|reservex.bhuvangolhar.space| V[Vercel: static web]
  V -->|/api/* rewrite| R[Render: API container]
  R -->|pooled, reservex_app| N[(Neon Postgres 18)]
  R -->|direct, owner, boot migrations| N
```

## Release flow

Pull request, then CI, then squash merge to `main`. Render deploys after CI passes; Vercel deploys on the push.

## First-time setup

1. **Neon:** project on PostgreSQL 18. Create database `reservex` owned by `neondb_owner`. Run `scripts/neon-init.sql` on it. Copy two connection strings for database `reservex`: pooled with role `reservex_app`, and direct (pooling off) with role `neondb_owner`.
2. **Render:** web service from this repository, runtime Docker, Dockerfile path `apps/api/Dockerfile`, build context `.`, instance Free, health check path `/api/health`, auto-deploy "After CI Checks Pass". Add the variables below. Add custom domain `api.reservex.bhuvangolhar.space`.
3. **Vercel:** import the repository with root directory `apps/web`. Add domain `reservex.bhuvangolhar.space`.
4. **Hostinger DNS:** CNAME `api.reservex` and CNAME `reservex`, each pointing to the exact target Render and Vercel show for that domain.
5. **TRUST_PROXY:** start with 1, call `/api/ready` through the web domain, read `forwardedHops` in the Render logs, and set that number.
6. **Seed** (below), then check with `./scripts/smoke-deployed.ps1`.

Generate the JWT secret with:

    node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"

Changing it invalidates all access tokens; clients recover with their refresh cookie.

Generate `QR_SECRET` the same way, separately, and keep it: changing it invalidates issued tickets. The API does not start without it, so add it before deploying.

## Seed the hosted database

Creates the demo accounts, 3 venues, 10 events and 20 shows. Safe to repeat: it also moves past shows into the future. Run it from your machine; Render needs no extra variable.

    $env:DATABASE_URL = Read-Host 'Neon direct owner string'
    $env:SEED_ADMIN_PASSWORD = Read-Host 'New admin password, 12+ characters'
    npm run db:seed
    Remove-Item Env:DATABASE_URL, Env:SEED_ADMIN_PASSWORD

| Account               | Password                            |
| --------------------- | ----------------------------------- |
| customer@example.com  | `demo-password-123` (public)        |
| organizer@example.com | `demo-password-123` (public)        |
| admin@example.com     | the `SEED_ADMIN_PASSWORD` you typed |

## Reset the hosted database

`scripts/neon-reset.sql` deletes every table and row, keeps the `reservex_app` role and restores its grants. It fixes `P3005` (tables without Prisma history). Afterwards redeploy the API, which applies all migrations, then seed.

## Environment (Render)

| Variable                         | Value                                       |
| -------------------------------- | ------------------------------------------- |
| NODE_ENV                         | production                                  |
| LOG_LEVEL                        | info                                        |
| CORS_ORIGINS                     | https://reservex.bhuvangolhar.space         |
| TRUST_PROXY                      | measured `forwardedHops`                    |
| DATABASE_URL                     | pooled string, role `reservex_app` (secret) |
| DATABASE_DIRECT_URL              | direct string, role `neondb_owner` (secret) |
| DB_POOL_MAX                      | 5                                           |
| RUN_MIGRATIONS_ON_BOOT           | true                                        |
| JWT_ACCESS_SECRET                | random, 32+ characters (secret)             |
| QR_SECRET                        | random, 32+ characters (secret)             |
| WEB_URL                          | https://reservex.bhuvangolhar.space         |
| REFRESH_TOKEN_TTL_DAYS           | 7                                           |
| AUTH_RATE_LIMIT_MAX              | 10                                          |
| REDIS_URL                        | internal Key Value URL (secret)             |
| RUN_WORKER_IN_API                | true                                        |
| CACHE_ENABLED                    | true (default)                              |
| HOLD_TTL_SECONDS                 | 600 (default)                               |
| HOLD_RATE_LIMIT_MAX              | 60 (default)                                |
| MAX_ACTIVE_HOLDS_PER_USER        | 3 (default)                                 |
| PAYMENT_PROVIDER                 | razorpay                                    |
| RAZORPAY_KEY_ID                  | test-mode key id, `rzp_test_...` (secret)   |
| RAZORPAY_KEY_SECRET              | test-mode key secret (secret)               |
| RAZORPAY_WEBHOOK_SECRET          | random, 16+ characters (secret)             |
| RAZORPAY_WEBHOOK_SECRET_PREVIOUS | empty, except while changing the secret     |
| EMAIL_PROVIDER                   | fake (Render free blocks SMTP)              |

Render provides `PORT`. Vercel needs no variables.

## Razorpay (test mode only)

1. Razorpay Dashboard in **Test Mode**: Account & Settings, API Keys, generate. Put the key id and secret into Render.
2. Account & Settings, Payment Capture: **Automatic** capture.
3. Generate a webhook secret, different from the key secret (the JWT command above works), and set it as `RAZORPAY_WEBHOOK_SECRET` in Render. Set `PAYMENT_PROVIDER=razorpay` and deploy.
4. Still in Test Mode: Account & Settings, Webhooks, Add New Webhook (test-mode OTP: 754081).
   - URL: `https://api.reservex.bhuvangolhar.space/api/v1/webhooks/razorpay` (the API domain, not the web rewrite).
   - Secret: the same value as in Render.
   - Events: `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed`.

The web app loads `checkout.razorpay.com`, so `apps/web/vercel.json` allows the Razorpay hosts in its Content Security Policy. If checkout stays blank, the browser console names the blocked host.

To try a payment in test mode, choose UPI and enter `success@razorpay` or `failure@razorpay`.

With `PAYMENT_PROVIDER=fake` the site runs in demo mode: any signed-in customer can complete a booking without paying.

A sleeping server can miss deliveries. The checkout callback confirms normal payments, and the reconcile job (at boot and every 10 minutes) asks Razorpay about the rest.

## Refunds and admin actions

Customers cancel in **My bookings** until 24 hours before the show. The admin account can act at any
time through Swagger UI (`/api/docs`), signed in with the token from `POST /api/v1/auth/login`:

- `POST /api/v1/admin/bookings/{id}/refund` refunds one booking, or sends a rejected refund again.
- `POST /api/v1/admin/events/{id}/cancel` cancels an event and refunds its bookings. It cannot be undone.

A refund shows as in progress until Razorpay sends `refund.processed`. With the fake provider no such
webhook arrives, so it stays in progress.

## Redis (Render Key Value)

1. Render: New, Key Value, instance Free, **same region as the API**, maxmemory policy `noeviction`.
2. Copy the **internal** URL into `REDIS_URL` on the web service and set `RUN_WORKER_IN_API` to `true`.
3. Deploy, then open `/api/ready`: it lists `"redis":"ok"`.

The free instance does not persist data and a workspace gets only one. Losing it must not lose correctness: Postgres is the source of truth. Without `REDIS_URL` the API runs jobs on in-process timers.

## Migrations

Keep `RUN_MIGRATIONS_ON_BOOT=true`: nothing else applies migrations on deploy.

## Rollback

- **API:** Render, service, Events, roll back to an earlier deploy. Afterwards check that auto-deploy is still on.
- **Web:** Vercel, project, Instant Rollback. Promote the latest deployment again once fixed.
- **Database:** migrations only move forward (manual scripts are in `apps/api/prisma/down/`). Keep them backward compatible (add first, remove in a later release) so older code still runs.

## Backup (manual)

    New-Item -ItemType Directory -Force -Path backups | Out-Null
    $url = Read-Host 'Neon direct owner string, as shown by Neon'
    docker run --rm -v "${PWD}\backups:/backup" postgres:18.7 pg_dump --format=custom --file=/backup/reservex.dump $url

## Keep-alive plan (built in Step 35)

- Monday to Saturday, 10:00-17:00 IST (04:30-11:30 UTC): `GET /api/health` every 10 minutes.
- Never ping `/api/ready`, because it wakes the database.
- Demo reset at 09:50 IST, after a wake ping at 09:47.

## Free-tier limits

- Render: sleeps after 15 idle minutes, about 1 minute to wake, may restart at any time, 750 instance hours per workspace per month, no persistent disk, no SMTP.
- Neon: 100 CU-hours and 1 GB storage per project per month; compute scales to zero after 5 idle minutes.
- Vercel Hobby: personal, non-commercial use.

## Known limitations

- Requests sent straight to the API domain have one proxy hop fewer, so their client IP can be spoofed.
- Vercel preview deployments proxy `/api` to the production API.
- No load testing against hosted services.
