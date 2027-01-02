# ADR-004: What Redis is for

## Context

The app needs delayed jobs, a little caching and rate limits. Seat state decides who gets a seat, so
it must not depend on anything that can be flushed, evicted or be unreachable.

## Decision

PostgreSQL is the only source of truth. Redis (Render Key Value when hosted) holds only what can be
lost:

| Use                               | If Redis is flushed                          | If Redis is down                    |
| --------------------------------- | -------------------------------------------- | ----------------------------------- |
| BullMQ jobs and schedules         | Schedules are written again within 5 minutes | No jobs run; requests still succeed |
| Cache: seat maps 2 s, events 30 s | Rebuilt on the next read                     | Every read goes to PostgreSQL       |
| Sliding-window rate limits        | Counts start again                           | Each process counts in memory       |

Redis is never used for locks or seat state. An expired hold counts as free in every query
(`held_until < now()`), with or without a job. Without `REDIS_URL`, jobs, cache and limits run in
the API process.

## Alternatives

- **Seat locks in Redis (`SET NX` with a TTL).** Fast, but a second source of truth: a flush frees
  held seats, and the database and Redis can disagree.
- **No Redis.** Jobs kept in process memory are lost on restart and not shared with a worker.
- **A job queue in PostgreSQL.** One less service. BullMQ was chosen for delays, retries with
  backoff and schedules that would otherwise be written by hand.

## Consequences

- While Redis is down, seats stay correct but refunds and ticket emails wait for it to return.
- `/api/ready` reports Redis as a dependency.
- Jobs lost in a flush are covered by the sweeper, which finds its work in the database.
- Jobs can run more than once, so every handler is idempotent.
- BullMQ needs `maxmemory-policy noeviction`; Compose sets it.
