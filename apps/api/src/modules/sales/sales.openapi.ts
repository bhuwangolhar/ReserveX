import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { errorResponseSchema, idParamsSchema, showSalesSchema } from '@reservex/shared';
import { jsonContent } from '../../common/openapi/json-content';

const error = (description: string) => ({ description, ...jsonContent(errorResponseSchema) });

export function registerSalesPaths(registry: OpenAPIRegistry): void {
  registry.registerPath({
    method: 'get',
    path: '/api/v1/organizer/shows/{id}/sales',
    tags: ['Organizer'],
    security: [{ bearerAuth: [] }],
    summary: 'Seats sold and revenue of your show',
    request: { params: idParamsSchema },
    responses: {
      200: { description: 'OK', ...jsonContent(showSalesSchema) },
      401: error('Not signed in'),
      403: error('Not an organizer'),
      404: error('Not found'),
    },
  });
}
