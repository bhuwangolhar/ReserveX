import { describe, expect, it } from 'vitest';
import { EnvValidationError, parseEnv } from './env';

const DATABASE_URL = 'postgresql://user:pw@localhost:5432/app';
const JWT_ACCESS_SECRET = 'unit-test-secret-at-least-32-characters';
const QR_SECRET = 'unit-test-qr-secret-at-least-32-characters';
const parse = (extra: NodeJS.ProcessEnv = {}) =>
  parseEnv({ DATABASE_URL, JWT_ACCESS_SECRET, QR_SECRET, ...extra });

describe('parseEnv', () => {
  it('applies defaults when only DATABASE_URL is set', () => {
    expect(parse()).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      LOG_LEVEL: 'info',
      CORS_ORIGINS: ['http://localhost:5173'],
      TRUST_PROXY: 0,
      DATABASE_URL,
      DATABASE_DIRECT_URL: DATABASE_URL,
      DB_POOL_MAX: 5,
      RUN_MIGRATIONS_ON_BOOT: false,
      RUN_WORKER_IN_API: false,
      CACHE_ENABLED: true,
      HOLD_TTL_SECONDS: 600,
      MAX_ACTIVE_HOLDS_PER_USER: 3,
      HOLD_RATE_LIMIT_MAX: 60,
      PAYMENT_PROVIDER: 'fake',
      EMAIL_PROVIDER: 'fake',
      SMTP_PORT: 1025,
      JWT_ACCESS_SECRET,
      QR_SECRET,
      WEB_URL: 'http://localhost:5173',
      REFRESH_TOKEN_TTL_DAYS: 7,
      AUTH_RATE_LIMIT_MAX: 10,
      EMAIL_FROM: 'ReserveX <tickets@reservex.local>',
    });
  });

  it('parses a comma-separated origin list and trims whitespace', () => {
    const env = parse({ CORS_ORIGINS: 'https://a.example.com, https://b.example.com ' });
    expect(env.CORS_ORIGINS).toEqual(['https://a.example.com', 'https://b.example.com']);
  });

  it('coerces numeric variables', () => {
    const env = parse({ PORT: '8080', TRUST_PROXY: '2', DB_POOL_MAX: '10' });
    expect([env.PORT, env.TRUST_PROXY, env.DB_POOL_MAX]).toEqual([8080, 2, 10]);
  });

  it('fails fast with a message naming the invalid variable', () => {
    expect(() => parse({ PORT: 'abc' })).toThrow(EnvValidationError);
    expect(() => parse({ PORT: 'abc' })).toThrow(/PORT/);
  });

  it('rejects a CORS origin that is not a URL', () => {
    expect(() => parse({ CORS_ORIGINS: 'not a url' })).toThrow(/CORS_ORIGINS/);
  });

  it('reports every invalid variable in one error', () => {
    expect(() => parse({ PORT: '0', LOG_LEVEL: 'loud' })).toThrow(/PORT[\s\S]*LOG_LEVEL/);
  });

  it('requires DATABASE_URL', () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
  });

  it('rejects a non-postgres URL without echoing its password', () => {
    let message = '';
    try {
      parseEnv({ DATABASE_URL: 'mysql://user:topsecret@localhost/app' });
    } catch (error) {
      message = String(error);
    }
    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain('topsecret');
  });

  it('keeps a separate direct URL when provided', () => {
    const direct = 'postgresql://owner:pw@localhost:5432/app';
    expect(parse({ DATABASE_DIRECT_URL: direct }).DATABASE_DIRECT_URL).toBe(direct);
  });

  it('reads boolean flags strictly', () => {
    expect(parse({ RUN_MIGRATIONS_ON_BOOT: 'false' }).RUN_MIGRATIONS_ON_BOOT).toBe(false);
    expect(parse({ RUN_MIGRATIONS_ON_BOOT: 'true' }).RUN_MIGRATIONS_ON_BOOT).toBe(true);
    expect(() => parse({ RUN_MIGRATIONS_ON_BOOT: 'yes' })).toThrow(/RUN_MIGRATIONS_ON_BOOT/);
  });

  it('treats an empty REDIS_URL as unset and rejects other protocols', () => {
    expect(parse({ REDIS_URL: '' }).REDIS_URL).toBeUndefined();
    expect(parse({ REDIS_URL: 'redis://localhost:6379' }).REDIS_URL).toBe('redis://localhost:6379');
    expect(() => parse({ REDIS_URL: 'http://localhost' })).toThrow(/REDIS_URL/);
  });

  it('requires SMTP_HOST only for the smtp sender', () => {
    expect(() => parse({ EMAIL_PROVIDER: 'smtp' })).toThrow(/SMTP_HOST/);
    expect(parse({ EMAIL_PROVIDER: 'smtp', SMTP_HOST: 'localhost' }).SMTP_HOST).toBe('localhost');
  });

  it('requires all three Razorpay values, and only test-mode keys', () => {
    const razorpay = {
      PAYMENT_PROVIDER: 'razorpay',
      RAZORPAY_KEY_ID: 'rzp_test_abc',
      RAZORPAY_KEY_SECRET: 'key-secret',
      RAZORPAY_WEBHOOK_SECRET: 'webhook-secret-16',
    };
    expect(parse(razorpay).PAYMENT_PROVIDER).toBe('razorpay');
    expect(() => parse({ PAYMENT_PROVIDER: 'razorpay' })).toThrow(
      /RAZORPAY_KEY_ID[\s\S]*RAZORPAY_KEY_SECRET[\s\S]*RAZORPAY_WEBHOOK_SECRET/,
    );
    expect(() => parse({ ...razorpay, RAZORPAY_KEY_ID: 'rzp_live_abc' })).toThrow(/test-mode/);
    expect(() => parse({ ...razorpay, RAZORPAY_KEY_SECRET: 'webhook-secret-16' })).toThrow(
      /must differ/,
    );
    expect(() => parse({ PAYMENT_PROVIDER: 'stripe' })).toThrow(/PAYMENT_PROVIDER/);
  });

  it('requires a long seed admin password, without echoing it', () => {
    expect(parse({ SEED_ADMIN_PASSWORD: '' }).SEED_ADMIN_PASSWORD).toBeUndefined();
    expect(() => parse({ SEED_ADMIN_PASSWORD: 'short-pw' })).toThrow(/SEED_ADMIN_PASSWORD/);
    expect(() => parse({ SEED_ADMIN_PASSWORD: 'short-pw' })).not.toThrow(/short-pw/);
  });

  it('requires a long JWT secret, without echoing it', () => {
    expect(() => parseEnv({ DATABASE_URL })).toThrow(/JWT_ACCESS_SECRET: is required/);
    expect(() => parse({ JWT_ACCESS_SECRET: 'too-short' })).toThrow(/at least 32/);
    expect(() => parse({ JWT_ACCESS_SECRET: 'too-short' })).not.toThrow(/too-short/);
  });

  it('requires a long QR secret and an http web address', () => {
    expect(() => parseEnv({ DATABASE_URL, JWT_ACCESS_SECRET })).toThrow(/QR_SECRET: is required/);
    expect(() => parse({ QR_SECRET: 'too-short' })).toThrow(/QR_SECRET/);
    expect(() => parse({ WEB_URL: 'ftp://example.com' })).toThrow(/WEB_URL/);
  });

  it('limits the pool size', () => {
    expect(() => parse({ DB_POOL_MAX: '11' })).toThrow(/DB_POOL_MAX/);
  });
});
