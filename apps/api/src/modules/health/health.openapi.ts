import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { healthResponseSchema, readinessResponseSchema } from '@reservex/shared';
import { jsonContent } from '../../common/openapi/json-content';

export function registerHealthPaths(registry: OpenAPIRegistry): void {
  registry.registerPath({
    method: 'get',
    path: '/api/health',
    tags: ['Health'],
    summary: 'Liveness (never touches the database)',
    responses: {
      200: { description: 'The process is up', ...jsonContent(healthResponseSchema) },
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/api/ready',
    tags: ['Health'],
    summary: 'Readiness of dependencies',
    responses: {
      200: { description: 'Ready', ...jsonContent(readinessResponseSchema) },
      503: { description: 'A dependency is down', ...jsonContent(readinessResponseSchema) },
    },
  });
}
