-- Prisma has no down migrations. Apply by hand, newest first, as the owner role.
BEGIN;
DROP TRIGGER IF EXISTS trg_app_metadata_set_updated_at ON app_metadata;
DROP FUNCTION IF EXISTS set_updated_at();
DROP TABLE IF EXISTS app_metadata;
DO $$
BEGIN
  EXECUTE format('ALTER DATABASE %I RESET timezone', current_database());
END;
$$;
DELETE FROM _prisma_migrations WHERE migration_name = '20261225064938_init_app_metadata';
COMMIT;
