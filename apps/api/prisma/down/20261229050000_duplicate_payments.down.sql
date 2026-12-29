-- Prisma has no down migrations. Apply by hand, newest first, as the owner role.
-- Deletes the records of extra payments and of their refunds.
BEGIN;
DELETE FROM refunds WHERE payment_id IN (SELECT id FROM payments WHERE is_duplicate);
DELETE FROM payments WHERE is_duplicate;
DROP INDEX IF EXISTS uq_payments_provider_order_id;
CREATE UNIQUE INDEX uq_payments_provider_order_id ON payments (provider_order_id);
ALTER TABLE payments DROP COLUMN is_duplicate;
DELETE FROM _prisma_migrations WHERE migration_name = '20261229050000_duplicate_payments';
COMMIT;
