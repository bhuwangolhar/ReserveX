import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createQrToken, readQrToken } from './tickets.tokens';

const SECRET = 'a-qr-secret-of-at-least-32-characters';
const ticketId = randomUUID();
const token = createQrToken(ticketId, SECRET);
const [id, signature] = token.split('.') as [string, string];
const encode = (value: string) => Buffer.from(value).toString('base64url');

describe('QR tokens', () => {
  it('reads back what it signed', () => {
    expect(readQrToken(token, SECRET)).toBe(ticketId);
  });

  it.each([
    ['another ticket with this signature', `${encode(randomUUID())}.${signature}`],
    [
      'this ticket with the signature of another',
      `${id}.${createQrToken('x', SECRET).split('.')[1]!}`,
    ],
    ['a shortened signature', `${id}.${signature.slice(0, -1)}`],
    [
      'the signature in another case',
      `${id}.${signature.toUpperCase() === signature ? signature.toLowerCase() : signature.toUpperCase()}`,
    ],
    ['base64 padding added', `${id}=.${signature}`],
    ['no signature', `${id}.`],
    ['nothing', ''],
    ['a very long string', 'A'.repeat(100_000)],
  ])('refuses %s', (_name, forged) => {
    expect(readQrToken(forged, SECRET)).toBeUndefined();
  });

  it('refuses a ticket signed with another secret', () => {
    expect(readQrToken(token, `${SECRET}-rotated`)).toBeUndefined();
  });
});
