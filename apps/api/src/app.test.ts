import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from './app';
import type { Env } from './config/env';
import { buildCapturingLogger, buildSilentLogger, buildTestEnv } from './test/helpers';

interface ErrorBody {
  error: { code: string; message: string; details: Record<string, unknown>; requestId: string };
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function buildApp(overrides: Partial<Env> = {}) {
  return createApp({ env: buildTestEnv(overrides), logger: buildSilentLogger() });
}

describe('request ids', () => {
  it('generates an id when the client sends none', async () => {
    const res = await request(buildApp()).get('/api/health');
    expect(res.headers['x-request-id']).toMatch(UUID_PATTERN);
  });

  it('echoes a safe client-supplied id', async () => {
    const res = await request(buildApp()).get('/api/health').set('X-Request-Id', 'abc-123');
    expect(res.headers['x-request-id']).toBe('abc-123');
  });

  it('replaces an unsafe client-supplied id', async () => {
    const res = await request(buildApp()).get('/api/health').set('X-Request-Id', 'bad id!');
    expect(res.headers['x-request-id']).toMatch(UUID_PATTERN);
  });
});

describe('error responses', () => {
  it('returns the standard body for unknown routes', async () => {
    const res = await request(buildApp()).get('/api/does-not-exist').expect(404);
    const body = res.body as ErrorBody;
    expect(body.error.code).toBe('NOT_FOUND');
    expect(body.error.details).toEqual({});
    expect(body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it('returns 400 BAD_REQUEST for malformed JSON', async () => {
    const res = await request(buildApp())
      .post('/api/anything')
      .set('Content-Type', 'application/json')
      .send('{"broken":')
      .expect(400);
    expect((res.body as ErrorBody).error.code).toBe('BAD_REQUEST');
  });

  it('returns 413 PAYLOAD_TOO_LARGE above the JSON limit', async () => {
    const res = await request(buildApp())
      .post('/api/anything')
      .send({ blob: 'x'.repeat(150_000) })
      .expect(413);
    expect((res.body as ErrorBody).error.code).toBe('PAYLOAD_TOO_LARGE');
  });
});

describe('security headers', () => {
  it('sets helmet defaults and hides x-powered-by', async () => {
    const res = await request(buildApp()).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['strict-transport-security']).toContain('max-age=');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
  });
});

describe('CORS allow-list', () => {
  const env = { CORS_ORIGINS: ['https://app.example.com'] };

  it('allows a listed origin with credentials', async () => {
    const res = await request(buildApp(env))
      .get('/api/health')
      .set('Origin', 'https://app.example.com');
    expect(res.headers['access-control-allow-origin']).toBe('https://app.example.com');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('adds no CORS headers for an unlisted origin', async () => {
    const res = await request(buildApp(env))
      .get('/api/health')
      .set('Origin', 'https://evil.example.com');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it.each(['null', 'https://app.example.com.evil.example', 'http://app.example.com'])(
    'gives the origin %s no access, preflight included',
    async (origin) => {
      const res = await request(buildApp(env))
        .options('/api/v1/bookings')
        .set('Origin', origin)
        .set('Access-Control-Request-Method', 'POST');
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    },
  );

  it('answers a preflight for a listed origin', async () => {
    const res = await request(buildApp(env))
      .options('/api/health')
      .set('Origin', 'https://app.example.com')
      .set('Access-Control-Request-Method', 'POST')
      .expect(204);
    expect(res.headers['access-control-allow-methods']).toContain('POST');
  });
});

describe('request logging', () => {
  it('never logs credentials and tags the log line with the request id', async () => {
    const { logger, lines } = buildCapturingLogger();
    const app = createApp({ env: buildTestEnv(), logger });

    const res = await request(app)
      .get('/api/missing')
      .set('Authorization', 'Bearer super-secret-token')
      .set('Cookie', 'session=super-secret-cookie');

    await vi.waitFor(() => {
      expect(lines.length).toBeGreaterThan(0);
    });
    const output = lines.join('');
    expect(output).not.toContain('super-secret-token');
    expect(output).not.toContain('super-secret-cookie');
    expect(output).toContain(res.headers['x-request-id']);
  });

  it('does not log health checks', async () => {
    const { logger, lines } = buildCapturingLogger();
    const app = createApp({ env: buildTestEnv(), logger });

    await request(app).get('/api/health').expect(200);
    // A logged request after it: once that line is here, one for the health check would be too.
    await request(app).get('/api/missing').expect(404);

    await vi.waitFor(() => {
      expect(lines.length).toBeGreaterThan(0);
    });
    expect(lines.join('')).not.toContain('/api/health');
  });

  it('logs the proxy hop count but no client IPs or query strings', async () => {
    const { logger, lines } = buildCapturingLogger();
    const app = createApp({ env: buildTestEnv(), logger });

    await request(app)
      .get('/api/missing?token=query-secret')
      .set('X-Forwarded-For', '203.0.113.9, 198.51.100.7');

    await vi.waitFor(() => {
      expect(lines.length).toBeGreaterThan(0);
    });
    const output = lines.join('');
    expect(output).not.toContain('203.0.113.9');
    expect(output).not.toContain('query-secret');
    expect(output).toContain('"forwardedHops":2');
  });
});
