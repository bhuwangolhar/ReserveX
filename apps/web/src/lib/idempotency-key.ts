/**
 * A new value for the Idempotency-Key header. Not randomUUID(): browsers offer that only on https
 * and localhost, which rules out testing from a phone on the local network.
 */
export function newIdempotencyKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
