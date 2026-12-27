-- Hand-written, and it must run before the foreign key: no booking can be real before bookings
-- exists, so a 'booked' seat was typed in by hand and would break it.
UPDATE "show_seats"
   SET "status" = CASE WHEN "status" = 'booked' THEN 'available' ELSE "status" END,
       "booking_id" = NULL, "updated_at" = now()
 WHERE "booking_id" IS NOT NULL;

-- CreateTable
CREATE TABLE "bookings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "show_id" UUID NOT NULL,
    "hold_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending_payment',
    "total_paise" INTEGER NOT NULL,
    "grace_until" TIMESTAMPTZ(6) NOT NULL,
    "confirmed_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),

    CONSTRAINT "pk_bookings" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_seats" (
    "booking_id" UUID NOT NULL,
    "show_id" UUID NOT NULL,
    "seat_id" UUID NOT NULL,
    "price_paise" INTEGER NOT NULL,

    CONSTRAINT "pk_booking_seats" PRIMARY KEY ("booking_id","seat_id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "booking_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_order_id" TEXT NOT NULL,
    "provider_payment_id" TEXT,
    "amount_paise" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'created',
    "failure_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),

    CONSTRAINT "pk_payments" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "uq_bookings_hold_id" ON "bookings"("hold_id");

-- CreateIndex
CREATE INDEX "idx_bookings_user_id_created_at" ON "bookings"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "idx_bookings_show_id" ON "bookings"("show_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_bookings_id_show_id" ON "bookings"("id", "show_id");

-- CreateIndex
CREATE INDEX "idx_booking_seats_show_id_seat_id" ON "booking_seats"("show_id", "seat_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_payments_provider_order_id" ON "payments"("provider_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_payments_provider_payment_id" ON "payments"("provider_payment_id");

-- CreateIndex
CREATE INDEX "idx_payments_booking_id" ON "payments"("booking_id");

-- CreateIndex
CREATE INDEX "idx_show_seats_booking_id" ON "show_seats"("booking_id");

-- AddForeignKey
ALTER TABLE "show_seats" ADD CONSTRAINT "fk_show_seats_booking_id" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "fk_bookings_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "fk_bookings_show_id" FOREIGN KEY ("show_id") REFERENCES "shows"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "fk_bookings_hold_id" FOREIGN KEY ("hold_id") REFERENCES "seat_holds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_seats" ADD CONSTRAINT "fk_booking_seats_booking_id" FOREIGN KEY ("booking_id", "show_id") REFERENCES "bookings"("id", "show_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_seats" ADD CONSTRAINT "fk_booking_seats_show_id_seat_id" FOREIGN KEY ("show_id", "seat_id") REFERENCES "show_seats"("show_id", "seat_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "fk_payments_booking_id" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written: enums and amounts.
ALTER TABLE "bookings"
    ADD CONSTRAINT "ck_bookings_status" CHECK ("status" IN
        ('pending_payment', 'confirmed', 'cancelled', 'expired', 'failed', 'refunded')),
    ADD CONSTRAINT "ck_bookings_total_paise_positive" CHECK ("total_paise" > 0);

ALTER TABLE "booking_seats"
    ADD CONSTRAINT "ck_booking_seats_price_paise_positive" CHECK ("price_paise" > 0);

ALTER TABLE "payments"
    ADD CONSTRAINT "ck_payments_provider" CHECK ("provider" IN ('razorpay', 'fake')),
    ADD CONSTRAINT "ck_payments_status"
    CHECK ("status" IN ('created', 'captured', 'failed', 'refunded')),
    ADD CONSTRAINT "ck_payments_amount_paise_positive" CHECK ("amount_paise" > 0);

-- Hand-written partial indexes: one open order per booking, and what the sweeper looks for.
CREATE UNIQUE INDEX "uq_payments_booking_id_created"
    ON "payments" ("booking_id") WHERE "status" = 'created';

CREATE INDEX "idx_bookings_grace_until"
    ON "bookings" ("grace_until") WHERE "status" = 'pending_payment';
