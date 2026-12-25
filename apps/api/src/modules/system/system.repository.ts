import type { DbExecutor } from '../../common/unit-of-work';
import type { AppMetadata } from '../../generated/prisma/client';

export type AppMetadataRow = AppMetadata;

export function createSystemRepository(db: DbExecutor) {
  return {
    async findByKey(key: string): Promise<AppMetadataRow | undefined> {
      return (await db.appMetadata.findUnique({ where: { key } })) ?? undefined;
    },

    upsert(key: string, value: string): Promise<AppMetadataRow> {
      return db.appMetadata.upsert({ where: { key }, create: { key, value }, update: { value } });
    },
  };
}

export type SystemRepository = ReturnType<typeof createSystemRepository>;
