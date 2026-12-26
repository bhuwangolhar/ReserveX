import { authResponseSchema } from '@reservex/shared';
import express from 'express';
import jwt from 'jsonwebtoken';
import request, { type Response } from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { errorHandler } from '../../common/middleware/error-handler';
import { createHttpLogger } from '../../common/middleware/http-logger';
import type { Env } from '../../config/env';
import { createTestDatabase } from '../../test/database';
import { buildSilentLogger, buildTestEnv } from '../../test/helpers';
import { signAccessToken } from './access-token';
import { createAuthGuards } from './index';

const database = createTestDatabase();
const buildApp = (overrides: Partial<Env> = {}) =>
  createApp({
    env: buildTestEnv({ AUTH_RATE_LIMIT_MAX: 1000, ...overrides }),
    logger: buildSilentLogger(),
    db: database.db,
  });
const app = buildApp();
const secret = buildTestEnv().JWT_ACCESS_SECRET;

beforeEach(() => database.reset());
afterAll(() => database.close());

const account = { email: 'asha@example.com', password: 'correct-horse', fullName: 'Asha Rao' };
const credentials = { email: account.email, password: account.password };
const post = (path: string) => request(app).post(`/api/v1/auth/${path}`);
const register = (body: object = account) => post('register').send(body);
const setCookie = (res: Response) => (res.headers['set-cookie'] as unknown as string[])[0]!;
const cookieOf = (res: Response) => setCookie(res).split(';')[0]!;
const withCookie = (path: string, cookie: string) =>
  post(path).set('Cookie', cookie).set('X-Requested-With', 'test');
const code = (res: Response) => (res.body as { error: { code: string } }).error.code;

describe('register', () => {
  it('creates a customer and returns a session', async () => {
    const res = await register().expect(201);
    const body = authResponseSchema.parse(res.body);
    expect(body.user).toMatchObject({ email: account.email, role: 'customer', phone: null });
    expect(JSON.stringify(res.body)).not.toMatch(/password|refreshToken/);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('sets a locked-down refresh cookie and stores only its hash', async () => {
    const res = await register().expect(201);
    expect(setCookie(res)).toMatch(/HttpOnly/);
    expect(setCookie(res)).toMatch(/SameSite=Strict/);
    expect(setCookie(res)).toMatch(/Path=\/api\/v1\/auth/);
    const token = cookieOf(res).split('=')[1]!;
    const { rows } = await database.pool.query<{ token_hash: string }>(
      'select token_hash from refresh_tokens',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.token_hash).not.toBe(token);
  });

  it('marks the cookie Secure in production', async () => {
    const res = await request(buildApp({ NODE_ENV: 'production' }))
      .post('/api/v1/auth/register')
      .send(account)
      .expect(201);
    expect(setCookie(res)).toMatch(/Secure/);
  });

  it('rejects a duplicate email in any letter case', async () => {
    await register().expect(201);
    const res = await register({ ...account, email: 'ASHA@Example.com' }).expect(409);
    expect(code(res)).toBe('EMAIL_TAKEN');
  });

  it('lets only one of two concurrent registrations win', async () => {
    const results = await Promise.all([register(), register()]);
    expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
  });

  it('refuses a chosen role and a short password', async () => {
    await register({ ...account, role: 'admin' }).expect(400);
    await register({ ...account, password: 'short' }).expect(400);
  });
});

describe('login and me', () => {
  it('signs in and reads the current user', async () => {
    await register().expect(201);
    const res = await post('login')
      .send({ email: ' Asha@Example.com ', password: account.password })
      .expect(200);
    const { accessToken } = authResponseSchema.parse(res.body);
    const me = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(me.body).toMatchObject({ email: account.email, fullName: account.fullName });
    expect(me.body).not.toHaveProperty('passwordHash');
  });

  it('answers a wrong password and an unknown email identically', async () => {
    await register().expect(201);
    const wrong = await post('login')
      .send({ email: account.email, password: 'wrong-password' })
      .expect(401);
    const unknown = await post('login')
      .send({ email: 'nobody@example.com', password: 'wrong-password' })
      .expect(401);
    expect(code(wrong)).toBe('INVALID_CREDENTIALS');
    expect((wrong.body as { error: { message: string } }).error.message).toBe(
      (unknown.body as { error: { message: string } }).error.message,
    );
  });

  it('rejects a missing, forged, expired or unsigned access token', async () => {
    const claims = { role: 'admin' };
    const sub = '00000000-0000-4000-8000-000000000001';
    const bad = [
      undefined,
      signAccessToken({ userId: sub, role: 'admin' }, 'another-secret-of-32-characters!!'),
      jwt.sign(claims, secret, { subject: sub, issuer: 'reservex', expiresIn: -10 }),
      jwt.sign(claims, '', { subject: sub, issuer: 'reservex', algorithm: 'none' }),
    ];
    for (const token of bad) {
      const req = request(app).get('/api/v1/auth/me');
      if (token) req.set('Authorization', `Bearer ${token}`);
      await req.expect(401);
    }
  });
});

describe('refresh and logout', () => {
  it('rotates the token', async () => {
    const first = cookieOf(await register().expect(201));
    const res = await withCookie('refresh', first).expect(200);
    expect(cookieOf(res)).not.toBe(first);
    await withCookie('refresh', cookieOf(res)).expect(200);
  });

  it('ends the whole sign-in when a used token comes back, but not other sign-ins', async () => {
    const stolen = cookieOf(await register().expect(201));
    const other = cookieOf(await post('login').send(credentials).expect(200));
    const current = cookieOf(await withCookie('refresh', stolen).expect(200));

    await withCookie('refresh', stolen).expect(401);
    await withCookie('refresh', current).expect(401);
    await withCookie('refresh', other).expect(200);
  });

  it('never gives two sessions for one token', async () => {
    const cookie = cookieOf(await register().expect(201));
    const results = await Promise.all([
      withCookie('refresh', cookie),
      withCookie('refresh', cookie),
    ]);
    expect(results.map((res) => res.status).sort()).toEqual([200, 401]);
  });

  it('rejects an expired token', async () => {
    const cookie = cookieOf(await register().expect(201));
    await database.pool.query(`update refresh_tokens set expires_at = now() - interval '1 second'`);
    await withCookie('refresh', cookie).expect(401);
  });

  it('requires the custom header and a cookie', async () => {
    const cookie = cookieOf(await register().expect(201));
    await post('refresh').set('Cookie', cookie).expect(403);
    await post('logout').set('Cookie', cookie).expect(403);
    await post('refresh').set('X-Requested-With', 'test').expect(401);
  });

  it('logs out: clears the cookie and revokes the token, and is safe to repeat', async () => {
    const cookie = cookieOf(await register().expect(201));
    const res = await withCookie('logout', cookie).expect(204);
    expect(setCookie(res)).toMatch(/reservex_rt=;/);
    await withCookie('refresh', cookie).expect(401);
    await withCookie('logout', cookie).expect(204);
  });
});

describe('rate limit', () => {
  it('returns 429 with the standard error body', async () => {
    const limited = buildApp({ AUTH_RATE_LIMIT_MAX: 2 });
    const attempt = () =>
      request(limited).post('/api/v1/auth/login').send({ email: account.email, password: 'x' });
    await attempt().expect(401);
    await attempt().expect(401);
    const res = await attempt().expect(429);
    expect(code(res)).toBe('RATE_LIMITED');
    expect(res.headers['ratelimit']).toBeDefined();
  });
});

describe('requireRole', () => {
  const { requireAuth, requireRole } = createAuthGuards(secret);
  const guarded = express();
  guarded.use(createHttpLogger(buildSilentLogger()));
  guarded.get('/organizers', requireAuth, requireRole('organizer', 'admin'), (_req, res) => {
    res.sendStatus(204);
  });
  guarded.use(errorHandler);

  it.each([
    ['customer', 403],
    ['organizer', 204],
    ['admin', 204],
  ] as const)('answers a %s with %i', async (role, status) => {
    const token = signAccessToken({ userId: '00000000-0000-4000-8000-000000000001', role }, secret);
    await request(guarded)
      .get('/organizers')
      .set('Authorization', `Bearer ${token}`)
      .expect(status);
  });
});
