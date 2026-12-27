import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { errorResponseSchema } from '@reservex/shared';
import { z } from 'zod';
import { jsonContent } from '../../common/openapi/json-content';

export function registerWebhookPaths(registry: OpenAPIRegistry): void {
  registry.registerPath({
    method: 'post',
    path: '/api/v1/webhooks/razorpay',
    tags: ['Webhooks'],
    summary: 'Payment events, signed by the provider over the raw body',
    request: {
      headers: z.object({
        'X-Razorpay-Signature': z.string(),
        'X-Razorpay-Event-Id': z.string(),
      }),
      body: jsonContent(z.object({ event: z.string(), payload: z.object({}) })),
    },
    responses: {
      200: { description: 'Accepted, or already handled' },
      400: {
        description: 'INVALID_SIGNATURE or unreadable event',
        ...jsonContent(errorResponseSchema),
      },
    },
  });
}
