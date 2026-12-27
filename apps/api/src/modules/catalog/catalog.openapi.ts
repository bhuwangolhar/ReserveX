import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import {
  errorResponseSchema,
  eventDetailSchema,
  eventListQuerySchema,
  eventListSchema,
  idParamsSchema,
  organizerEventListSchema,
  organizerEventSchema,
  pageQuerySchema,
  seatMapSchema,
  showDetailSchema,
  venueListSchema,
} from '@reservex/shared';
import type { z } from 'zod';
import { jsonContent } from '../../common/openapi/json-content';

const error = (description: string) => ({ description, ...jsonContent(errorResponseSchema) });
const ok = (schema: z.ZodType) => ({ description: 'OK', ...jsonContent(schema) });

export function registerCatalogPaths(registry: OpenAPIRegistry): void {
  const get = (
    path: string,
    summary: string,
    schema: z.ZodType,
    request: { params?: typeof idParamsSchema; query?: z.ZodObject } = {},
    secured = false,
  ) =>
    registry.registerPath({
      method: 'get',
      path: `/api/v1${path}`,
      tags: [secured ? 'Organizer' : 'Catalog'],
      summary,
      request,
      ...(secured ? { security: [{ bearerAuth: [] }] } : {}),
      responses: {
        200: ok(schema),
        ...(request.params ? { 404: error('Not found') } : {}),
        ...(request.query ? { 400: error('Invalid request') } : {}),
        ...(secured ? { 401: error('Not signed in'), 403: error('Not an organizer') } : {}),
      },
    });

  get('/events', 'Published events with upcoming shows', eventListSchema, {
    query: eventListQuerySchema,
  });
  get('/events/{id}', 'One event and its upcoming shows', eventDetailSchema, {
    params: idParamsSchema,
  });
  get('/shows/{id}', 'One upcoming show with section prices', showDetailSchema, {
    params: idParamsSchema,
  });
  get('/shows/{id}/seats', 'Seat map with availability (send If-None-Match)', seatMapSchema, {
    params: idParamsSchema,
  });
  get(
    '/organizer/events',
    'Your events',
    organizerEventListSchema,
    { query: pageQuerySchema },
    true,
  );
  get(
    '/organizer/events/{id}',
    'Your event with its shows',
    organizerEventSchema,
    { params: idParamsSchema },
    true,
  );
  get('/organizer/venues', 'Venues you can put a show in', venueListSchema, {}, true);
}
