-- Prisma has no down migrations. Apply by hand, newest first, as the owner role.
BEGIN;
DROP TABLE IF EXISTS idempotency_keys;
DELETE FROM _prisma_migrations WHERE migration_name = '20261227102828_idempotency_keys';
COMMIT;
