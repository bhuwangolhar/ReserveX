import type { DbExecutor } from '../../common/unit-of-work';
import type { AppMetadata } from '../../generated/prisma/client';

export type AppMetadataRow = AppMetadata;

export function createSystemRepository(db: DbExecutor) {
  return {
    async findByKey(key: string): Promise<AppMetadataRow | undefined> {
      return (await db.appMetadata.findUnique({ where: { key } })) ?? undefined;
    },

    /** Empties every table but the migration history. Needs the owner role, not the app role. */
    async deleteAllData(): Promise<void> {
      await db.$executeRaw`
        DO $$
        BEGIN
          EXECUTE (
            SELECT 'TRUNCATE TABLE ' || string_agg(format('%I.%I', schemaname, tablename), ', ') || ' CASCADE'
            FROM pg_tables
            WHERE schemaname = current_schema() AND tablename <> '_prisma_migrations'
          );
        END
        $$`;
    },

    upsert(key: string, value: string): Promise<AppMetadataRow> {
      return db.appMetadata.upsert({ where: { key }, create: { key, value }, update: { value } });
    },
  };
}

export type SystemRepository = ReturnType<typeof createSystemRepository>;
