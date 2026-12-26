import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import {
  createdEventSchema,
  createEventSchema,
  errorResponseSchema,
  idParamsSchema,
  updateEventSchema,
} from '@reservex/shared';
import { jsonContent } from '../../common/openapi/json-content';

const error = (description: string) => ({ description, ...jsonContent(errorResponseSchema) });
const common = { tags: ['Organizer'], security: [{ bearerAuth: [] }] };
const denied = { 401: error('Not signed in'), 403: error('Not an organizer') };

export function registerEventPaths(registry: OpenAPIRegistry): void {
  registry.registerPath({
    ...common,
    method: 'post',
    path: '/api/v1/organizer/events',
    summary: 'Create a draft event',
    request: { body: jsonContent(createEventSchema) },
    responses: {
      201: { description: 'Created', ...jsonContent(createdEventSchema) },
      400: error('Invalid request'),
      ...denied,
    },
  });
  registry.registerPath({
    ...common,
    method: 'patch',
    path: '/api/v1/organizer/events/{id}',
    summary: 'Edit or publish your event',
    request: { params: idParamsSchema, body: jsonContent(updateEventSchema) },
    responses: {
      204: { description: 'Updated' },
      404: error('Not found'),
      409: error('Not allowed in the current state'),
      422: error('Cannot be published yet'),
      ...denied,
    },
  });
  registry.registerPath({
    ...common,
    method: 'delete',
    path: '/api/v1/organizer/events/{id}',
    summary: 'Delete an unused draft',
    request: { params: idParamsSchema },
    responses: {
      204: { description: 'Deleted' },
      404: error('Not found'),
      409: error('Not a draft, or it has shows'),
      ...denied,
    },
  });
}
