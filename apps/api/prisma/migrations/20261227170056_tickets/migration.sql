-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "ticket_email_sent_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "tickets" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "booking_id" UUID NOT NULL,
    "show_id" UUID NOT NULL,
    "seat_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'valid',
    "qr_token" TEXT NOT NULL,
    "used_at" TIMESTAMPTZ(6),
    "checked_in_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),

    CONSTRAINT "pk_tickets" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "uq_tickets_qr_token" ON "tickets"("qr_token");

-- CreateIndex
CREATE INDEX "idx_tickets_booking_id" ON "tickets"("booking_id", "show_id");

-- CreateIndex
CREATE INDEX "idx_tickets_show_id_seat_id" ON "tickets"("show_id", "seat_id");

-- CreateIndex
CREATE INDEX "idx_tickets_checked_in_by" ON "tickets"("checked_in_by");

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "fk_tickets_booking_id" FOREIGN KEY ("booking_id", "show_id") REFERENCES "bookings"("id", "show_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "fk_tickets_show_id_seat_id" FOREIGN KEY ("show_id", "seat_id") REFERENCES "show_seats"("show_id", "seat_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "fk_tickets_checked_in_by" FOREIGN KEY ("checked_in_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Hand-written: enum, and at most one live ticket per seat of a show (I2). Void ones stay.
ALTER TABLE "tickets"
    ADD CONSTRAINT "ck_tickets_status" CHECK ("status" IN ('valid', 'used', 'void'));

CREATE UNIQUE INDEX "uq_tickets_show_id_seat_id"
    ON "tickets" ("show_id", "seat_id") WHERE "status" <> 'void';
