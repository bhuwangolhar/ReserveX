-- A second capture on a paid order needs its own row, so that it can be refunded (ADR-002).
ALTER TABLE "payments" ADD COLUMN "is_duplicate" BOOLEAN NOT NULL DEFAULT false;

-- One first payment per order; duplicates share the order id.
DROP INDEX "uq_payments_provider_order_id";
CREATE UNIQUE INDEX "uq_payments_provider_order_id"
    ON "payments" ("provider_order_id") WHERE NOT "is_duplicate";
