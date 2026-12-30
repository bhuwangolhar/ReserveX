# Security

What protects what, and where it is tested. Test files are under `apps/api/src`.

| Risk                             | Protection                                                                                                                                      | Tests                                                            |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Forged webhook                   | HMAC-SHA256 over the raw bytes, compared in constant time, before anything is parsed                                                            | `modules/webhooks/webhooks.test.ts`                              |
| Replayed webhook                 | Event ids are stored once. The id is an unsigned header, so every handler is also idempotent. A signed event older than 8 days is refused       | `modules/webhooks/webhooks.test.ts`                              |
| Leaked or rotated webhook secret | It must differ from the API key secret. A previous secret is accepted only while configured                                                     | `config/env.test.ts`, `common/payments/razorpay-gateway.test.ts` |
| Forged or altered QR code        | HMAC of the ticket id, checked before the database is asked                                                                                     | `modules/tickets/tickets.tokens.test.ts`, `check-in.test.ts`     |
| Ticket used twice                | One conditional `UPDATE`                                                                                                                        | `modules/tickets/check-in.test.ts`                               |
| Reused `Idempotency-Key`         | Keys are per user and tied to method, path and body. Rejected requests store nothing                                                            | `common/idempotency/idempotency.test.ts`                         |
| Tampered price                   | Prices come from the database. Request bodies naming one are refused                                                                            | `modules/bookings/bookings.test.ts`                              |
| Another site calling the API     | CORS allow-list, `SameSite=Strict` refresh cookie, a custom header on refresh and logout                                                        | `app.test.ts`, `modules/auth/auth.test.ts`                       |
| Browser attacks                  | helmet on the API, Content Security Policy and related headers on the web app (`apps/web/vercel.json`)                                          | `app.test.ts`                                                    |
| Secrets or personal data in logs | No headers, addresses or query strings. Errors keep only type, message, stack and database codes, with emails, tokens and URL passwords removed | `common/errors/serialize-error.test.ts`, `app.test.ts`           |

## Dependencies

`npm audit` runs in CI. `overrides` in the root `package.json` pins patched versions of three
transitive packages whose parents still ask for older ones. Remove an override once
`npm ls <name>` shows the parent asking for a patched version itself.

## Changing the webhook secret

Razorpay signs retries of an older event with the secret that was current when it happened.

1. In Render, set `RAZORPAY_WEBHOOK_SECRET_PREVIOUS` to the current secret and
   `RAZORPAY_WEBHOOK_SECRET` to the new one. Deploy.
2. Change the secret of the webhook in the Razorpay Dashboard to the new one.
3. A day later, remove `RAZORPAY_WEBHOOK_SECRET_PREVIOUS` and deploy.
