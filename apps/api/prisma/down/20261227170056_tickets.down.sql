-- Prisma has no down migrations. Apply by hand, newest first, as the owner role.
BEGIN;
DROP TABLE IF EXISTS tickets;
ALTER TABLE bookings DROP COLUMN IF EXISTS ticket_email_sent_at;
DELETE FROM _prisma_migrations WHERE migration_name = '20261227170056_tickets';
COMMIT;
