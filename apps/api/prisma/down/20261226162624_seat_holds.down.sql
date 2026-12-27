-- Prisma has no down migrations. Apply by hand, newest first, as the owner role.
BEGIN;
UPDATE show_seats SET status = 'available', hold_id = NULL, held_until = NULL WHERE status = 'held';
ALTER TABLE show_seats DROP CONSTRAINT IF EXISTS fk_show_seats_hold_id;
DROP INDEX IF EXISTS idx_show_seats_hold_id;
DROP TABLE IF EXISTS seat_holds;
DELETE FROM _prisma_migrations WHERE migration_name = '20261226162624_seat_holds';
COMMIT;
