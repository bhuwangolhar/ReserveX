-- Hand-written, and it must run before the foreign key: no hold can be real before seat_holds
-- exists, so any hold_id already in show_seats was typed in by hand and would break it.
UPDATE "show_seats"
   SET "status" = CASE WHEN "status" = 'held' THEN 'available' ELSE "status" END,
       "hold_id" = NULL, "held_until" = NULL, "updated_at" = now()
 WHERE "hold_id" IS NOT NULL;

-- CreateTable
CREATE TABLE "seat_holds" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "show_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),

    CONSTRAINT "pk_seat_holds" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_seat_holds_user_id" ON "seat_holds"("user_id");

-- CreateIndex
CREATE INDEX "idx_seat_holds_show_id" ON "seat_holds"("show_id");

-- CreateIndex
CREATE INDEX "idx_show_seats_hold_id" ON "show_seats"("hold_id");

-- AddForeignKey
ALTER TABLE "show_seats" ADD CONSTRAINT "fk_show_seats_hold_id" FOREIGN KEY ("hold_id") REFERENCES "seat_holds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seat_holds" ADD CONSTRAINT "fk_seat_holds_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seat_holds" ADD CONSTRAINT "fk_seat_holds_show_id" FOREIGN KEY ("show_id") REFERENCES "shows"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written: the status enum, and one active hold per user per show.
ALTER TABLE "seat_holds"
    ADD CONSTRAINT "ck_seat_holds_status"
    CHECK ("status" IN ('active', 'converted', 'released', 'expired'));

CREATE UNIQUE INDEX "uq_seat_holds_user_id_show_id_active"
    ON "seat_holds" ("user_id", "show_id") WHERE "status" = 'active';
