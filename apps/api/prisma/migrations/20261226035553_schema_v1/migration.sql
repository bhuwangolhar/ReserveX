-- Hand-written: users.email is citext. Trusted extension, so the database owner may create it.
CREATE EXTENSION IF NOT EXISTS citext;

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" CITEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "phone" TEXT,
    "role" TEXT NOT NULL DEFAULT 'customer',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),

    CONSTRAINT "pk_users" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "venues" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "layout" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),

    CONSTRAINT "pk_venues" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sections" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "venue_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "row_count" INTEGER NOT NULL,
    "seats_per_row" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),

    CONSTRAINT "pk_sections" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seats" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "venue_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "row_label" TEXT NOT NULL,
    "seat_number" INTEGER NOT NULL,
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),

    CONSTRAINT "pk_seats" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organizer_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "poster_url" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),

    CONSTRAINT "pk_events" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shows" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_id" UUID NOT NULL,
    "venue_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "sales_open_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),

    CONSTRAINT "pk_shows" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_tiers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "show_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "price_paise" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),

    CONSTRAINT "pk_price_tiers" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "show_seats" (
    "show_id" UUID NOT NULL,
    "seat_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'available',
    "hold_id" UUID,
    "booking_id" UUID,
    "held_until" TIMESTAMPTZ(6),
    "price_paise" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),

    CONSTRAINT "pk_show_seats" PRIMARY KEY ("show_id","seat_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "uq_users_email" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "uq_sections_venue_id_name" ON "sections"("venue_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "uq_sections_venue_id_position" ON "sections"("venue_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "uq_sections_id_venue_id" ON "sections"("id", "venue_id");

-- CreateIndex
CREATE INDEX "idx_seats_section_id_venue_id" ON "seats"("section_id", "venue_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_seats_venue_id_row_label_seat_number" ON "seats"("venue_id", "row_label", "seat_number");

-- CreateIndex
CREATE INDEX "idx_events_organizer_id" ON "events"("organizer_id");

-- CreateIndex
CREATE INDEX "idx_shows_event_id" ON "shows"("event_id");

-- CreateIndex
CREATE INDEX "idx_shows_venue_id" ON "shows"("venue_id");

-- CreateIndex
CREATE INDEX "idx_price_tiers_section_id" ON "price_tiers"("section_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_price_tiers_show_id_section_id" ON "price_tiers"("show_id", "section_id");

-- CreateIndex
CREATE INDEX "idx_show_seats_seat_id" ON "show_seats"("seat_id");

-- AddForeignKey
ALTER TABLE "sections" ADD CONSTRAINT "fk_sections_venue_id" FOREIGN KEY ("venue_id") REFERENCES "venues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seats" ADD CONSTRAINT "fk_seats_venue_id" FOREIGN KEY ("venue_id") REFERENCES "venues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seats" ADD CONSTRAINT "fk_seats_section_id" FOREIGN KEY ("section_id", "venue_id") REFERENCES "sections"("id", "venue_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "fk_events_organizer_id" FOREIGN KEY ("organizer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shows" ADD CONSTRAINT "fk_shows_event_id" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shows" ADD CONSTRAINT "fk_shows_venue_id" FOREIGN KEY ("venue_id") REFERENCES "venues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_tiers" ADD CONSTRAINT "fk_price_tiers_show_id" FOREIGN KEY ("show_id") REFERENCES "shows"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_tiers" ADD CONSTRAINT "fk_price_tiers_section_id" FOREIGN KEY ("section_id") REFERENCES "sections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "show_seats" ADD CONSTRAINT "fk_show_seats_show_id" FOREIGN KEY ("show_id") REFERENCES "shows"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "show_seats" ADD CONSTRAINT "fk_show_seats_seat_id" FOREIGN KEY ("seat_id") REFERENCES "seats"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written below: CHECK constraints, the partial index and the updated_at triggers.

ALTER TABLE "users"
    ADD CONSTRAINT "ck_users_email_not_blank" CHECK (length(trim("email"::text)) > 0),
    ADD CONSTRAINT "ck_users_full_name_not_blank" CHECK (length(trim("full_name")) > 0),
    ADD CONSTRAINT "ck_users_role" CHECK ("role" IN ('customer', 'organizer', 'admin'));

ALTER TABLE "venues"
    ADD CONSTRAINT "ck_venues_name_not_blank" CHECK (length(trim("name")) > 0);

ALTER TABLE "sections"
    ADD CONSTRAINT "ck_sections_row_count_positive" CHECK ("row_count" > 0),
    ADD CONSTRAINT "ck_sections_seats_per_row_positive" CHECK ("seats_per_row" > 0),
    ADD CONSTRAINT "ck_sections_position_not_negative" CHECK ("position" >= 0);

ALTER TABLE "seats"
    ADD CONSTRAINT "ck_seats_seat_number_positive" CHECK ("seat_number" > 0),
    ADD CONSTRAINT "ck_seats_coordinates_not_negative" CHECK ("x" >= 0 AND "y" >= 0);

ALTER TABLE "events"
    ADD CONSTRAINT "ck_events_title_not_blank" CHECK (length(trim("title")) > 0),
    ADD CONSTRAINT "ck_events_status" CHECK ("status" IN ('draft', 'published', 'cancelled'));

ALTER TABLE "shows"
    ADD CONSTRAINT "ck_shows_status" CHECK ("status" IN ('scheduled', 'on_sale', 'sold_out', 'cancelled', 'completed')),
    ADD CONSTRAINT "ck_shows_ends_after_start" CHECK ("ends_at" > "starts_at"),
    ADD CONSTRAINT "ck_shows_sales_open_before_start" CHECK ("sales_open_at" <= "starts_at");

ALTER TABLE "price_tiers"
    ADD CONSTRAINT "ck_price_tiers_price_paise_positive" CHECK ("price_paise" > 0);

ALTER TABLE "show_seats"
    ADD CONSTRAINT "ck_show_seats_status" CHECK ("status" IN ('available', 'held', 'booked', 'blocked')),
    ADD CONSTRAINT "ck_show_seats_held_fields" CHECK ("status" <> 'held' OR ("hold_id" IS NOT NULL AND "held_until" IS NOT NULL)),
    ADD CONSTRAINT "ck_show_seats_booked_fields" CHECK ("status" <> 'booked' OR "booking_id" IS NOT NULL),
    ADD CONSTRAINT "ck_show_seats_price_paise_positive" CHECK ("price_paise" > 0);

-- Availability queries and holds only look at free seats.
CREATE INDEX "idx_show_seats_show_id_available" ON "show_seats" ("show_id") WHERE "status" = 'available';

CREATE TRIGGER trg_users_set_updated_at
BEFORE UPDATE ON "users"
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_venues_set_updated_at
BEFORE UPDATE ON "venues"
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_sections_set_updated_at
BEFORE UPDATE ON "sections"
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_seats_set_updated_at
BEFORE UPDATE ON "seats"
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_events_set_updated_at
BEFORE UPDATE ON "events"
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_shows_set_updated_at
BEFORE UPDATE ON "shows"
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_price_tiers_set_updated_at
BEFORE UPDATE ON "price_tiers"
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_show_seats_set_updated_at
BEFORE UPDATE ON "show_seats"
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
