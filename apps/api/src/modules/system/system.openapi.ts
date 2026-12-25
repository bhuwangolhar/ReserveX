import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import {
  errorResponseSchema,
  metadataParamsSchema,
  metadataQuerySchema,
  systemMetadataSchema,
} from '@reservex/shared';
import { jsonContent } from '../../common/openapi/json-content';

export function registerSystemPaths(registry: OpenAPIRegistry): void {
  registry.registerPath({
    method: 'get',
    path: '/api/v1/system/metadata/{key}',
    tags: ['System'],
    summary: 'Read one public metadata value',
    request: { params: metadataParamsSchema, query: metadataQuerySchema },
    responses: {
      200: { description: 'The value', ...jsonContent(systemMetadataSchema) },
      400: { description: 'Invalid request', ...jsonContent(errorResponseSchema) },
      404: { description: 'Not seeded', ...jsonContent(errorResponseSchema) },
    },
  });
}
