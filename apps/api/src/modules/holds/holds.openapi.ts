import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import {
  createHoldSchema,
  errorResponseSchema,
  holdSchema,
  idParamsSchema,
} from '@reservex/shared';
import { z } from 'zod';
import { jsonContent } from '../../common/openapi/json-content';

const error = (description: string) => ({ description, ...jsonContent(errorResponseSchema) });
const common = { tags: ['Holds'], security: [{ bearerAuth: [] }] };
const failures = {
  401: error('Not signed in'),
  403: error('Not a customer'),
  404: error('Not found'),
};

export function registerHoldPaths(registry: OpenAPIRegistry): void {
  registry.registerPath({
    ...common,
    method: 'post',
    path: '/api/v1/shows/{id}/holds',
    summary: 'Hold up to 6 seats, all or nothing',
    request: {
      params: idParamsSchema,
      headers: z.object({ 'Idempotency-Key': z.string().min(8).max(200) }),
      body: jsonContent(createHoldSchema),
    },
    responses: {
      201: { description: 'Held', ...jsonContent(holdSchema) },
      400: error('Invalid request'),
      ...failures,
      409: error('SEATS_UNAVAILABLE, HOLD_ALREADY_ACTIVE, TOO_MANY_HOLDS or SALES_NOT_OPEN'),
      422: error('A seat is not part of this show, or IDEMPOTENCY_KEY_REUSED'),
      429: error('Too many requests'),
    },
  });
  registry.registerPath({
    ...common,
    method: 'get',
    path: '/api/v1/holds/{id}',
    summary: 'Your hold',
    request: { params: idParamsSchema },
    responses: { 200: { description: 'OK', ...jsonContent(holdSchema) }, ...failures },
  });
  registry.registerPath({
    ...common,
    method: 'delete',
    path: '/api/v1/holds/{id}',
    summary: 'Release your hold',
    request: { params: idParamsSchema },
    responses: {
      204: { description: 'Released' },
      ...failures,
      409: error('Already booked'),
      429: error('Too many requests'),
    },
  });
}
