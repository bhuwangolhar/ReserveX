-- Prisma has no down migrations. Apply by hand, newest first, as the owner role.
BEGIN;
DROP TABLE IF EXISTS payment_events;
DELETE FROM _prisma_migrations WHERE migration_name = '20261227164704_payment_events';
COMMIT;
