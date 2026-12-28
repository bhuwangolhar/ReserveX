import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import {
  adminRefundSchema,
  errorResponseSchema,
  eventCancellationSchema,
  idParamsSchema,
} from '@reservex/shared';
import { jsonContent } from '../../common/openapi/json-content';

const error = (description: string) => ({ description, ...jsonContent(errorResponseSchema) });
const common = {
  method: 'post' as const,
  tags: ['Admin'],
  security: [{ bearerAuth: [] }],
  request: { params: idParamsSchema },
};
const failures = {
  401: error('Not signed in'),
  403: error('Not an admin'),
  404: error('Not found'),
  429: error('Too many requests'),
};

export function registerAdminPaths(registry: OpenAPIRegistry): void {
  registry.registerPath({
    ...common,
    path: '/api/v1/admin/bookings/{id}/refund',
    summary: 'Refund a booking at any time, or retry a rejected refund',
    responses: {
      200: { description: 'OK', ...jsonContent(adminRefundSchema) },
      ...failures,
      409: error('BOOKING_NOT_CANCELLABLE'),
    },
  });
  registry.registerPath({
    ...common,
    path: '/api/v1/admin/events/{id}/cancel',
    summary: 'Cancel an event and refund its bookings',
    responses: {
      200: { description: 'OK', ...jsonContent(eventCancellationSchema) },
      ...failures,
    },
  });
}
