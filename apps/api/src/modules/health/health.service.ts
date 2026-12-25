import type { Logger } from 'pino';
import { withTimeout } from '../../common/with-timeout';

export interface ReadinessCheck {
  name: string;
  check: () => Promise<void>;
}

export type CheckStatus = 'ok' | 'fail';

export interface ReadinessReport {
  ready: boolean;
  checks: Record<string, CheckStatus>;
}

export interface HealthServiceOptions {
  readinessChecks: readonly ReadinessCheck[];
  logger: Logger;
  checkTimeoutMs?: number;
}

export function createHealthService(options: HealthServiceOptions) {
  const { readinessChecks, logger, checkTimeoutMs = 2000 } = options;

  return {
    getLiveness() {
      return { status: 'ok' as const, uptimeSeconds: Math.floor(process.uptime()) };
    },

    async getReadiness(): Promise<ReadinessReport> {
      const results = await Promise.all(
        readinessChecks.map(async ({ name, check }) => {
          try {
            await withTimeout(
              check(),
              checkTimeoutMs,
              `Readiness check timed out after ${String(checkTimeoutMs)} ms`,
            );
            return [name, 'ok'] as const;
          } catch (err) {
            logger.warn({ check: name, err }, 'Readiness check failed');
            return [name, 'fail'] as const;
          }
        }),
      );
      return {
        ready: results.every(([, status]) => status === 'ok'),
        checks: Object.fromEntries(results),
      };
    },
  };
}

export type HealthService = ReturnType<typeof createHealthService>;
