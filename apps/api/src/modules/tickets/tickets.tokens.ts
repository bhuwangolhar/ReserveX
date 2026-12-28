import { createHmac } from 'node:crypto';

/** base64url(id).base64url(HMAC-SHA256(id)): check-in can reject a forgery without the database. */
export function createQrToken(ticketId: string, secret: string): string {
  const signature = createHmac('sha256', secret).update(ticketId).digest('base64url');
  return `${Buffer.from(ticketId).toString('base64url')}.${signature}`;
}
