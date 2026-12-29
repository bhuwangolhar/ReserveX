import { signAccessToken } from '../modules/auth';
import type { createFakePaymentGateway } from '../common/payments/fake-payment-gateway';
import type { Actor } from './world';

export interface Reply {
  status: number;
  body: unknown;
}

/** Talks to the API over real HTTP, and keeps count of what it answered. */
export function createClient({
  baseUrl,
  jwtSecret,
  gateway,
}: {
  baseUrl: string;
  jwtSecret: string;
  gateway: ReturnType<typeof createFakePaymentGateway>;
}) {
  const statuses = new Map<string, number>();
  const serverErrors: string[] = [];

  async function send(
    method: string,
    path: string,
    headers: Record<string, string>,
    body?: string,
  ): Promise<Reply> {
    const res = await fetch(`${baseUrl}/api/v1${path}`, {
      method,
      headers: { ...(body !== undefined && { 'Content-Type': 'application/json' }), ...headers },
      ...(body !== undefined && { body }),
    });
    const text = await res.text();
    const route = `${method} ${path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id')}`;
    const key = `${route} ${String(res.status)}`;
    statuses.set(key, (statuses.get(key) ?? 0) + 1);
    if (res.status >= 500) serverErrors.push(`${key} ${text}`);
    return { status: res.status, body: text ? (JSON.parse(text) as unknown) : undefined };
  }

  return {
    statuses,
    serverErrors,

    call(actor: Actor, method: string, path: string, body?: object, idempotencyKey?: string) {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${signAccessToken({ userId: actor.id, role: actor.role }, jwtSecret)}`,
        ...(idempotencyKey && { 'Idempotency-Key': idempotencyKey }),
      };
      return send(method, path, headers, body && JSON.stringify(body));
    },

    /** A delivery signed as the provider would sign it. */
    webhook(eventId: string, event: string, payload: object) {
      const body = JSON.stringify({ event, payload });
      return send(
        'POST',
        '/webhooks/razorpay',
        {
          'X-Razorpay-Signature': gateway.signWebhook(Buffer.from(body)),
          'X-Razorpay-Event-Id': eventId,
        },
        body,
      );
    },
  };
}

export type Client = ReturnType<typeof createClient>;
