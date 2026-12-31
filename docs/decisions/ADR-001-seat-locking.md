# ADR-001: How seats are locked

## Context

Many buyers want the same seats at once. A seat must never have two owners, a request for several
seats must get all or none, and Redis must not be needed for correctness.

## Decision

One transaction in PostgreSQL (READ COMMITTED). Before it, one plain read turns away requests for
seats that are already taken; it locks nothing and decides nothing.

1. Insert the hold row. A partial unique index allows one active hold per user per show.
2. Select the wanted `show_seats` rows that are free or expired, ordered by seat id,
   `FOR UPDATE SKIP LOCKED`, and update them to `held` in the same statement.
3. If fewer rows changed than were asked for, roll everything back and answer 409.

Expiry is part of the condition (`held_until < now()`), so no job has to run first.

## Alternatives

- **Blocking `SELECT … FOR UPDATE`.** Also correct. Contenders wait for the winner's transaction and
  then find the seats taken, holding a pooled connection while they wait. Two requests that lock
  overlapping seats in different orders can deadlock unless every writer sorts its locks.
- **Optimistic `version` column.** Read, then update `WHERE version = $seen`, and retry on a miss.
  No waiting on reads, but it needs a second round trip and retry logic, and on a popular show many
  attempts are wasted.
- **SERIALIZABLE isolation.** Correct with no explicit locks, but every caller must retry
  serialization failures, and conflicts rise with contention.
- **A lock in Redis.** Adds a second source of truth that can be flushed or expire early.

## Consequences

- A contender fails at once instead of queueing.
- `SKIP LOCKED` can report a seat as taken while the transaction locking it later rolls back. The
  buyer refreshes the map and tries again.
- Every other writer of `show_seats` (repricing, release, booking) must also use conditional updates.

The alternatives were not load-tested against this design. The hot-show scenario in
[the load tests](../performance.md) exercises the chosen path.
