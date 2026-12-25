import type { HealthResponse, ReadinessResponse } from '@reservex/shared';
import type { Request, Response } from 'express';
import type { HealthService } from './health.service';

export function createHealthController(service: HealthService) {
  return {
    liveness: (_req: Request, res: Response): void => {
      const body: HealthResponse = service.getLiveness();
      res.set('Cache-Control', 'no-store');
      res.status(200).json(body);
    },

    readiness: async (_req: Request, res: Response): Promise<void> => {
      const report = await service.getReadiness();
      const body: ReadinessResponse = {
        status: report.ready ? 'ready' : 'not_ready',
        checks: report.checks,
      };
      res.set('Cache-Control', 'no-store');
      res.status(report.ready ? 200 : 503).json(body);
    },
  };
}

export type HealthController = ReturnType<typeof createHealthController>;
