import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import {
  createHoldSchema,
  errorResponseSchema,
  holdSchema,
  idParamsSchema,
} from '@reservex/shared';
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
    request: { params: idParamsSchema, body: jsonContent(createHoldSchema) },
    responses: {
      201: { description: 'Held', ...jsonContent(holdSchema) },
      400: error('Invalid request'),
      ...failures,
      409: error('SEATS_UNAVAILABLE, HOLD_ALREADY_ACTIVE or SALES_NOT_OPEN'),
      422: error('A seat is not part of this show'),
      429: error('Too many requests'),
    },
  });
}
