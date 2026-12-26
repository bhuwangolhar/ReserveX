import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import {
  createdShowSchema,
  createShowSchema,
  errorResponseSchema,
  idParamsSchema,
  updateShowSchema,
} from '@reservex/shared';
import { jsonContent } from '../../common/openapi/json-content';

const error = (description: string) => ({ description, ...jsonContent(errorResponseSchema) });
const common = { tags: ['Organizer'], security: [{ bearerAuth: [] }] };
const failures = {
  401: error('Not signed in'),
  403: error('Not an organizer'),
  404: error('Not found'),
  409: error('Not allowed in the current state'),
};

export function registerShowPaths(registry: OpenAPIRegistry): void {
  registry.registerPath({
    ...common,
    method: 'post',
    path: '/api/v1/organizer/events/{id}/shows',
    summary: 'Add a show and generate its seats',
    request: { params: idParamsSchema, body: jsonContent(createShowSchema) },
    responses: {
      201: { description: 'Created', ...jsonContent(createdShowSchema) },
      400: error('Invalid request'),
      422: error('Venue, times or prices do not fit'),
      ...failures,
    },
  });
  registry.registerPath({
    ...common,
    method: 'patch',
    path: '/api/v1/organizer/shows/{id}',
    summary: 'Change times or prices while no seat is claimed',
    request: { params: idParamsSchema, body: jsonContent(updateShowSchema) },
    responses: {
      204: { description: 'Updated' },
      422: error('Times or prices do not fit'),
      ...failures,
    },
  });
  registry.registerPath({
    ...common,
    method: 'delete',
    path: '/api/v1/organizer/shows/{id}',
    summary: 'Delete a show of a draft event',
    request: { params: idParamsSchema },
    responses: { 204: { description: 'Deleted' }, ...failures },
  });
}
