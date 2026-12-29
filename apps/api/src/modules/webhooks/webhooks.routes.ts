import express, { Router } from 'express';
import type { createWebhooksService } from './webhooks.service';

const rawJson = express.raw({ type: 'application/json', limit: '100kb' });

export function createWebhooksRouter(service: ReturnType<typeof createWebhooksService>): Router {
  const router = Router();
  router.post('/webhooks/razorpay', rawJson, async (req, res) => {
    await service.receive({
      rawBody: req.body,
      signature: req.get('x-razorpay-signature'),
      eventId: req.get('x-razorpay-event-id'),
    });
    res.json({ received: true });
  });
  return router;
}
