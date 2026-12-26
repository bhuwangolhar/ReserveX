-- Prisma has no down migrations. Apply by hand, newest first, as the owner role.
-- Signs everyone out.
BEGIN;
DROP TABLE IF EXISTS refresh_tokens;
DELETE FROM _prisma_migrations WHERE migration_name = '20261226104141_auth_refresh_tokens';
COMMIT;
