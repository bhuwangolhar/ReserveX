-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "payment_id" UUID NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "provider_refund_id" TEXT,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),

    CONSTRAINT "pk_refunds" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "uq_refunds_payment_id" ON "refunds"("payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_refunds_provider_refund_id" ON "refunds"("provider_refund_id");

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "fk_refunds_payment_id" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written: enum, amount, and what the sweeper looks for.
ALTER TABLE "refunds"
    ADD CONSTRAINT "ck_refunds_status" CHECK ("status" IN ('pending', 'processed', 'failed')),
    ADD CONSTRAINT "ck_refunds_amount_paise_positive" CHECK ("amount_paise" > 0);

CREATE INDEX "idx_refunds_created_at_unsent"
    ON "refunds" ("created_at") WHERE "status" = 'pending' AND "provider_refund_id" IS NULL;
