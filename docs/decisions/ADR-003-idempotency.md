# ADR-003: Idempotent holds and bookings

## Context

A phone on a weak network can lose the reply to a request that succeeded, and the retry must not do
the work twice. Holding seats and creating a booking are the two requests where that matters.

## Decision

Both require an `Idempotency-Key` header. Keys are rows in `idempotency_keys`, one per user and key.

1. One `INSERT … ON CONFLICT` claims the key, so two identical requests cannot both win.
2. The row keeps a SHA-256 of the method, path and body (object keys sorted).
3. The response is stored before it is sent.

| A later request with the same key          | Answer                                     |
| ------------------------------------------ | ------------------------------------------ |
| Same request, finished                     | The stored response, `Idempotent-Replayed` |
| Different request                          | 422 `IDEMPOTENCY_KEY_REUSED`               |
| Same request, still running                | 409 `REQUEST_IN_PROGRESS`                  |
| Same request, "running" for more than 60 s | Taken over and run again                   |
| After a 5xx, or after 24 hours             | Run again                                  |

Client errors (4xx) from the handler are stored like successes. Requests that fail authentication or
validation never claim a key.

Payments need no client key: webhooks are deduplicated by Razorpay's event id in `payment_events`,
and `finalizeBooking` decides from the booking's and payment's current state.

## Alternatives

- **Disable the button.** Does nothing for a lost reply or a reload.
- **Only unique constraints.** They stop the duplicate row, but the retry gets an error instead of
  the original answer.
- **Keys in Redis.** A flush would forget them, and they could not be trusted after it.
- **Key written in the same transaction as the work.** Closes the gap below, but booking calls the
  payment provider between two transactions, so no single transaction covers it.

## Consequences

- Each of these requests costs extra database writes.
- The work and the stored response are not atomic. If the process dies between them, the retry runs
  again after 60 s: a booking returns the one the hold already has, and a hold answers
  `HOLD_ALREADY_ACTIVE` instead of the original 201.
- A request still running after 60 s can be run a second time beside itself. The unique indexes (one
  active hold per user per show, one booking per hold) still apply.
- A new attempt needs a new key: a stored 409 is replayed to the old one.
