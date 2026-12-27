-- Hand-written partial indexes for the sweeper, which runs every minute. Each covers only the
-- rows that can expire, so it stays small however much history accumulates.
CREATE INDEX "idx_show_seats_held_until" ON "show_seats" ("held_until") WHERE "status" = 'held';

CREATE INDEX "idx_seat_holds_expires_at" ON "seat_holds" ("expires_at") WHERE "status" = 'active';
