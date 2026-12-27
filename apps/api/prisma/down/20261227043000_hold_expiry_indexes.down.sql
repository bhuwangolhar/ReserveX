-- Prisma has no down migrations. Apply by hand, newest first, as the owner role.
BEGIN;
DROP INDEX IF EXISTS idx_show_seats_held_until;
DROP INDEX IF EXISTS idx_seat_holds_expires_at;
DELETE FROM _prisma_migrations WHERE migration_name = '20261227043000_hold_expiry_indexes';
COMMIT;
