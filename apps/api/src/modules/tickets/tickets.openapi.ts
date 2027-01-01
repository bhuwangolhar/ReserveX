import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { bookingTicketsSchema, errorResponseSchema, idParamsSchema } from '@reservex/shared';
import { jsonContent } from '../../common/openapi/json-content';

const error = (description: string) => ({ description, ...jsonContent(errorResponseSchema) });

export function registerTicketPaths(registry: OpenAPIRegistry): void {
  registry.registerPath({
    method: 'get',
    path: '/api/v1/bookings/{id}/tickets',
    tags: ['Tickets'],
    security: [{ bearerAuth: [] }],
    summary: 'The tickets of your booking',
    request: { params: idParamsSchema },
    responses: {
      200: { description: 'OK', ...jsonContent(bookingTicketsSchema) },
      401: error('Not signed in'),
      403: error('Not a customer'),
      404: error('Not found'),
    },
  });
}
