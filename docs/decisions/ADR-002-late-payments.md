# ADR-002: Late, repeated and extra payments

## Context

A customer can pay after the seat hold has run out, retry after a failure, or be charged twice for
one order. Reports arrive from the checkout callback, the webhook and the reconcile job, in any order
and more than once, and a sleeping free-tier server can receive them much later.

## Decision

All three paths call one `finalizeBooking`, which locks the booking and decides from its state:

| Situation                                                    | Result                                     |
| ------------------------------------------------------------ | ------------------------------------------ |
| Paid by `grace_until` (hold expiry + 15 minutes), seats free | Confirmed                                  |
| Paid by `grace_until`, any seat taken                        | No seat booked, refund                     |
| Paid after `grace_until`                                     | No seat booked, refund                     |
| Booking or show cancelled                                    | Refund                                     |
| Attempt failed, then another succeeds on the same order      | Treated as one normal payment              |
| Second captured payment on a paid order                      | Stored as a duplicate payment and refunded |

"Paid" is the payment's `created_at` as reported by Razorpay in the webhook or the order's payments.
The checkout callback carries no time, so the database clock counts then. The first report that
reaches `finalizeBooking` decides, and later ones change nothing.

## Alternatives

- **Refund anything after the hold expires.** Simpler, but rejects a customer who paid in the last
  seconds for seats nobody else wants.
- **Confirm whenever the seats are free, however late.** The customer may have given up and booked
  elsewhere hours earlier.
- **Judge by arrival time only.** A server that was asleep would refund payments made in time.
- **Only log a second payment.** The money stays with us and depends on someone reading the logs.

## Consequences

- Money is never kept without seats: every capture either books seats or gets a refund row.
- `payments` can hold more than one row per order. Only the row with `is_duplicate = false` drives the
  booking; the unique index covers that row alone.
- `created_at` is when the payment was started. A payment authorised much later (Razorpay's late
  authorisation) is judged by its start and is confirmed only if the seats are still free.
- An extra payment on an already paid order that no callback or webhook ever reports is not found,
  because reconciliation asks only about unpaid bookings.
- A payment whose amount differs from the order is logged and left for a person to check.
