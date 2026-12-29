import type { Router } from 'express';
import { createWebhooksRouter } from './webhooks.routes';
import { createWebhooksService } from './webhooks.service';

export { registerWebhookPaths } from './webhooks.openapi';

/** Mount before express.json: the signature covers the exact bytes received. */
export function createWebhooksModule(
  dependencies: Parameters<typeof createWebhooksService>[0],
): Router {
  return createWebhooksRouter(createWebhooksService(dependencies));
}
