import { OpenApiGeneratorV31, OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { registerAuthPaths } from './modules/auth';
import { registerHealthPaths } from './modules/health';
import { registerSystemPaths } from './modules/system';

export function buildOpenApiDocument() {
  const registry = new OpenAPIRegistry();
  registerHealthPaths(registry);
  registerSystemPaths(registry);
  registerAuthPaths(registry);
  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: { title: 'ReserveX API', version: '0.1.0' },
    servers: [{ url: '/' }],
  });
}
