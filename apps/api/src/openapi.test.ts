import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from './app';
import { buildSilentLogger, buildTestEnv } from './test/helpers';

const app = createApp({ env: buildTestEnv(), logger: buildSilentLogger() });

describe('API documentation', () => {
  it('documents the public endpoints from the shared schemas', async () => {
    const res = await request(app).get('/api/openapi.json').expect(200);
    const doc = res.body as {
      openapi: string;
      paths: Record<string, unknown>;
      components: { schemas: Record<string, unknown> };
    };
    expect(doc.openapi).toBe('3.1.0');
    expect(Object.keys(doc.paths).sort()).toEqual([
      '/api/health',
      '/api/ready',
      '/api/v1/admin/bookings/{id}/refund',
      '/api/v1/admin/events/{id}/cancel',
      '/api/v1/auth/login',
      '/api/v1/auth/logout',
      '/api/v1/auth/me',
      '/api/v1/auth/refresh',
      '/api/v1/auth/register',
      '/api/v1/bookings',
      '/api/v1/bookings/{id}',
      '/api/v1/bookings/{id}/cancel',
      '/api/v1/bookings/{id}/payment/simulate',
      '/api/v1/bookings/{id}/payment/verify',
      '/api/v1/bookings/{id}/tickets',
      '/api/v1/events',
      '/api/v1/events/{id}',
      '/api/v1/holds/{id}',
      '/api/v1/me/bookings',
      '/api/v1/organizer/events',
      '/api/v1/organizer/events/{id}',
      '/api/v1/organizer/events/{id}/shows',
      '/api/v1/organizer/shows/{id}',
      '/api/v1/organizer/shows/{id}/sales',
      '/api/v1/organizer/venues',
      '/api/v1/shows/{id}',
      '/api/v1/shows/{id}/holds',
      '/api/v1/shows/{id}/seats',
      '/api/v1/system/metadata/{key}',
      '/api/v1/tickets/check-in',
      '/api/v1/webhooks/razorpay',
    ]);
    expect(Object.keys(doc.components.schemas)).toEqual(
      expect.arrayContaining([
        'ErrorResponse',
        'HealthResponse',
        'ReadinessResponse',
        'SystemMetadata',
        'RegisterRequest',
        'AuthResponse',
      ]),
    );
  });

  it('serves Swagger UI', async () => {
    const res = await request(app).get('/api/docs/').expect(200);
    expect(res.text).toContain('swagger-ui');
  });
});
