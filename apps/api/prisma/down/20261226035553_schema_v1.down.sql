-- Prisma has no down migrations. Apply by hand, newest first, as the owner role.
-- Deletes every row in these tables. Triggers, indexes and constraints go with them.
BEGIN;
DROP TABLE IF EXISTS show_seats, price_tiers, shows, events, seats, sections, venues, users;
DROP EXTENSION IF EXISTS citext;
DELETE FROM _prisma_migrations WHERE migration_name = '20261226035553_schema_v1';
COMMIT;
