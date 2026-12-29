-- Prisma has no down migrations. Apply by hand, newest first, as the owner role.
BEGIN;
DROP TABLE IF EXISTS refunds;
DELETE FROM _prisma_migrations WHERE migration_name = '20261227104605_refunds';
COMMIT;
