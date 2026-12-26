-- DropIndex
DROP INDEX "idx_shows_event_id";

-- CreateIndex
CREATE INDEX "idx_shows_event_id_starts_at" ON "shows"("event_id", "starts_at");

-- Hand-written: categories are an enum (text + CHECK), matching EVENT_CATEGORIES in shared.
ALTER TABLE "events"
    ADD CONSTRAINT "ck_events_category"
    CHECK ("category" IN ('music', 'comedy', 'theatre', 'sports', 'conference'));
