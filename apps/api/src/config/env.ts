import { z } from 'zod';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const originList = z
  .string()
  .default('http://localhost:5173')
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0),
  )
  .pipe(z.array(z.url()));

const postgresUrl = z.url({
  protocol: /^postgres(ql)?$/,
  error: 'must be a postgres:// or postgresql:// URL',
});

// Not z.coerce.boolean(): that turns the string "false" into true.
const booleanFlag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

// Docker Compose passes unset variables through as empty strings.
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
    CORS_ORIGINS: originList,
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    DATABASE_URL: postgresUrl,
    DATABASE_DIRECT_URL: postgresUrl.optional(),
    DB_POOL_MAX: z.coerce.number().int().min(1).max(10).default(5),
    // When set, logs how long queries waited for a connection. Used by the load tests.
    DB_POOL_STATS_INTERVAL_MS: z.coerce.number().int().min(100).optional(),
    RUN_MIGRATIONS_ON_BOOT: booleanFlag,
    // Without Redis, jobs run on in-process timers.
    REDIS_URL: optional(z.url({ protocol: /^rediss?$/, error: 'must be a redis:// URL' })),
    RUN_WORKER_IN_API: booleanFlag,
    // false makes every catalog read hit the database, to compare under load (Step 29).
    CACHE_ENABLED: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),
    PAYMENT_PROVIDER: z.enum(['fake', 'razorpay']).default('fake'),
    // Test-mode keys only: this project never moves real money.
    RAZORPAY_KEY_ID: optional(z.string().startsWith('rzp_test_', 'must be a test-mode key')),
    RAZORPAY_KEY_SECRET: optional(z.string().min(1)),
    RAZORPAY_WEBHOOK_SECRET: optional(z.string().min(16)),
    // Set only while changing the secret, for a day.
    RAZORPAY_WEBHOOK_SECRET_PREVIOUS: optional(z.string().min(16)),
    // Lets local scripts sign fake payments. Random when unset.
    FAKE_GATEWAY_SECRET: optional(z.string().min(16)),
    EMAIL_PROVIDER: z.enum(['fake', 'smtp']).default('fake'),
    SMTP_HOST: optional(z.string().min(1)),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
    EMAIL_FROM: z.string().min(1).default('ReserveX <tickets@reservex.local>'),
    JWT_ACCESS_SECRET: z.string({ error: 'is required' }).min(32, 'must be at least 32 characters'),
    // Signs ticket QR codes. Changing it makes every issued ticket invalid.
    QR_SECRET: z.string({ error: 'is required' }).min(32, 'must be at least 32 characters'),
    // Where the web app is, for links in emails.
    WEB_URL: z.url({ protocol: /^https?$/ }).default('http://localhost:5173'),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
    // How long chosen seats stay reserved before payment.
    HOLD_TTL_SECONDS: z.coerce.number().int().min(5).max(1800).default(600),
    // Unpaid holds one user may have at once, across all shows.
    MAX_ACTIVE_HOLDS_PER_USER: z.coerce.number().int().min(1).max(20).default(3),
    // Per user in any 15 minutes: hold and release requests, and separately booking and payment.
    HOLD_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(60),
    // Register and login attempts per client IP in any 15 minutes.
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(10),
    // Only the seed script needs it.
    SEED_ADMIN_PASSWORD: optional(z.string().min(12)),
  })
  .refine((env) => env.EMAIL_PROVIDER !== 'smtp' || env.SMTP_HOST !== undefined, {
    path: ['SMTP_HOST'],
    error: 'is required when EMAIL_PROVIDER=smtp',
  })
  .superRefine((env, context) => {
    if (env.PAYMENT_PROVIDER !== 'razorpay') return;
    for (const name of [
      'RAZORPAY_KEY_ID',
      'RAZORPAY_KEY_SECRET',
      'RAZORPAY_WEBHOOK_SECRET',
    ] as const) {
      if (env[name] !== undefined) continue;
      context.addIssue({
        code: 'custom',
        path: [name],
        message: 'is required when PAYMENT_PROVIDER=razorpay',
      });
    }
    // Sharing one would let whoever holds the webhook secret sign a payment callback, or back.
    if (env.RAZORPAY_WEBHOOK_SECRET && env.RAZORPAY_WEBHOOK_SECRET === env.RAZORPAY_KEY_SECRET) {
      context.addIssue({
        code: 'custom',
        path: ['RAZORPAY_WEBHOOK_SECRET'],
        message: 'must differ from RAZORPAY_KEY_SECRET',
      });
    }
  })
  .transform((env) => ({
    ...env,
    DATABASE_DIRECT_URL: env.DATABASE_DIRECT_URL ?? env.DATABASE_URL,
  }));

export type Env = z.infer<typeof envSchema>;

export class EnvValidationError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    super(
      `Invalid environment configuration:\n${issues.map((issue) => `  - ${issue}`).join('\n')}`,
    );
    this.name = 'EnvValidationError';
    this.issues = issues;
  }
}

export function parseEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new EnvValidationError(
      result.error.issues.map((issue) => {
        const path = issue.path.map(String).join('.');
        return `${path.length > 0 ? path : '(root)'}: ${issue.message}`;
      }),
    );
  }
  return result.data;
}
