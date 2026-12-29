import { createHmac } from 'node:crypto';
import { sameSignature } from '../../common/payments/signatures';

/** base64url(id).base64url(HMAC-SHA256(id)): check-in can reject a forgery without the database. */
export function createQrToken(ticketId: string, secret: string): string {
  const signature = createHmac('sha256', secret).update(ticketId).digest('base64url');
  return `${Buffer.from(ticketId).toString('base64url')}.${signature}`;
}

/** The ticket id, only if this secret signed the token. No database is involved. */
export function readQrToken(token: string, secret: string): string | undefined {
  const ticketId = Buffer.from(token.split('.')[0]!, 'base64url').toString();
  // Comparing whole tokens also rejects extra parts and other spellings of the same bytes.
  return sameSignature(createQrToken(ticketId, secret), token) ? ticketId : undefined;
}
