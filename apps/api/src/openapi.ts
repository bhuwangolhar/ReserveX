import { registerHoldPaths } from './modules/holds';
import { OpenApiGeneratorV31, OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { registerAdminPaths } from './modules/admin';
import { registerAuthPaths } from './modules/auth';
import { registerBookingPaths } from './modules/bookings';
import { registerCatalogPaths } from './modules/catalog';
import { registerEventPaths } from './modules/events';
import { registerHealthPaths } from './modules/health';
import { registerSalesPaths } from './modules/sales';
import { registerShowPaths } from './modules/shows';
import { registerSystemPaths } from './modules/system';
import { registerTicketPaths } from './modules/tickets';
import { registerWebhookPaths } from './modules/webhooks';

export function buildOpenApiDocument() {
  const registry = new OpenAPIRegistry();
  registerHealthPaths(registry);
  registerSystemPaths(registry);
  registerAuthPaths(registry);
  registerCatalogPaths(registry);
  registerEventPaths(registry);
  registerShowPaths(registry);
  registerSalesPaths(registry);
  registerAdminPaths(registry);
  registerHoldPaths(registry);
  registerBookingPaths(registry);
  registerTicketPaths(registry);
  registerWebhookPaths(registry);
  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: { title: 'ReserveX API', version: '0.1.0' },
    servers: [{ url: '/' }],
  });
}
