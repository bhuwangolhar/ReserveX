import type { SystemMetadata } from '@reservex/shared';
import type { Request, Response } from 'express';
import { getMetadataRequest } from './system.schemas';
import type { SystemService } from './system.service';

export function createSystemController(service: SystemService) {
  return {
    getMetadata: async (req: Request, res: Response): Promise<void> => {
      const { params, query } = getMetadataRequest.data(req);
      const row = await service.getMetadata(params.key);
      const body: SystemMetadata = { key: params.key, value: row.value };
      if (query.includeUpdatedAt === 'true') body.updatedAt = row.updatedAt.toISOString();
      res.status(200).json(body);
    },
  };
}

export type SystemController = ReturnType<typeof createSystemController>;
