# Performance

The load tests and what was changed because of them. Figures are in the README and in
[load-tests](load-tests); the query plans are at the end of each report there.

## Changed

**A hold for seats that are gone is turned away early.** In the hot show most requests ask for a
seat that someone already has. Each one opened a transaction, locked the user, wrote a hold row,
tried the claim and rolled everything back. Now one plain read answers first. It locks nothing and
decides nothing: the claim is still the only statement that takes a seat, so a request that passes
the read and loses the race gets the same 409 as before. A buyer who has a hold of their own skips
the shortcut, so that they are still told about that hold. A request that succeeds costs one more
read.

**Show prices are read with one join.** The seat map, the show page and the organizer's event read
them, and through the ORM's relation that was two round trips.

## Left alone

**Indexes.** The plans show index scans for the seat claim and for the rows of one show. The tables
read from end to end are small, or most of the table is wanted anyway, so an index would add write
cost and save nothing. The partial indexes for the sweeper and for active holds are already there.

**Pool size.** Waiting for a connection shows that requests are queueing, not why. The default stays
at 5 per process: the deployed API has a small share of a CPU and uses Neon's pooled connection
string, with 5 to 10 connections. The README compares 5 and 10 on the hot show.

**Cache.** Seat maps are cached for 2 seconds and event pages for 30, and writes invalidate them.
Scenario A, with the cache on and off, shows what that is worth.
