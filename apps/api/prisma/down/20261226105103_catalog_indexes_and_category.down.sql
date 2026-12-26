-- Prisma has no down migrations. Apply by hand, newest first, as the owner role.
BEGIN;
ALTER TABLE events DROP CONSTRAINT IF EXISTS ck_events_category;
DROP INDEX IF EXISTS idx_shows_event_id_starts_at;
CREATE INDEX idx_shows_event_id ON shows (event_id);
DELETE FROM _prisma_migrations WHERE migration_name = '20261226105103_catalog_indexes_and_category';
COMMIT;
