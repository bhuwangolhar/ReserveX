import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import {
  bookingTicketsSchema,
  checkInResultSchema,
  checkInSchema,
  errorResponseSchema,
  idParamsSchema,
} from '@reservex/shared';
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
  registry.registerPath({
    method: 'post',
    path: '/api/v1/tickets/check-in',
    tags: ['Tickets'],
    security: [{ bearerAuth: [] }],
    summary: 'Admit one ticket to your show, exactly once',
    request: { body: { required: true, ...jsonContent(checkInSchema) } },
    responses: {
      200: { description: 'Admitted', ...jsonContent(checkInResultSchema) },
      400: error('INVALID_TICKET_CODE or a bad request'),
      401: error('Not signed in'),
      403: error('Not an organizer'),
      404: error('Not a ticket of your events'),
      409: error('TICKET_ALREADY_USED, TICKET_VOID or WRONG_SHOW'),
      429: error('Too many requests'),
    },
  });
}
