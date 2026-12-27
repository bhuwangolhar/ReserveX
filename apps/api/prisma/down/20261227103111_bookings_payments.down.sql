-- Prisma has no down migrations. Apply by hand, newest first, as the owner role.
-- Deletes every booking and payment; booked seats go back on sale.
BEGIN;
UPDATE show_seats SET status = 'available', booking_id = NULL WHERE booking_id IS NOT NULL;
ALTER TABLE show_seats DROP CONSTRAINT IF EXISTS fk_show_seats_booking_id;
DROP INDEX IF EXISTS idx_show_seats_booking_id;
DROP TABLE IF EXISTS payments;
DROP TABLE IF EXISTS booking_seats;
DROP TABLE IF EXISTS bookings;
DELETE FROM _prisma_migrations WHERE migration_name = '20261227103111_bookings_payments';
COMMIT;
