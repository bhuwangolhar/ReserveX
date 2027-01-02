import type { Pool } from 'pg';

/**
 * The rules no interleaving of requests may break (I1 to I3). Each query returns the rows that
 * break one, as ids only. Every change to this data happens in one transaction, so they hold at
 * any moment, under load too, not only once it has stopped.
 */
const INVARIANTS: { name: string; rule: string; sql: string }[] = [
  {
    name: 'inventory-complete',
    rule: 'I1: every priced seat of a show has its show_seats row',
    sql: `
      select sh.id as show_id, se.id as seat_id
      from shows sh
      join seats se on se.venue_id = sh.venue_id
      join price_tiers pt on pt.show_id = sh.id and pt.section_id = se.section_id
      left join show_seats ss on ss.show_id = sh.id and ss.seat_id = se.id
      where ss.seat_id is null`,
  },
  {
    name: 'seat-has-one-owner',
    rule: 'I1: only a held seat names a hold, only a booked seat names a booking',
    sql: `
      select show_id, seat_id from show_seats
      where (status <> 'held' and (hold_id is not null or held_until is not null))
         or (status <> 'booked' and booking_id is not null)`,
  },
  {
    name: 'held-seat-has-live-hold',
    rule: 'I1: a seat still held belongs to an active hold of the same show',
    sql: `
      select ss.show_id, ss.seat_id, ss.hold_id
      from show_seats ss
      join seat_holds h on h.id = ss.hold_id
      where ss.status = 'held' and ss.held_until > now()
        and (h.status <> 'active' or h.show_id <> ss.show_id)`,
  },
  {
    name: 'booked-seat-has-confirmed-booking',
    rule: 'I1: a booked seat belongs to a confirmed booking that lists it',
    sql: `
      select ss.show_id, ss.seat_id, ss.booking_id
      from show_seats ss
      left join bookings b on b.id = ss.booking_id and b.status = 'confirmed'
      left join booking_seats bs on bs.booking_id = b.id and bs.seat_id = ss.seat_id
      where ss.status = 'booked' and bs.seat_id is null`,
  },
  {
    name: 'seat-sold-once',
    rule: 'I1: no seat is in two confirmed bookings',
    sql: `
      select bs.show_id, bs.seat_id
      from booking_seats bs
      join bookings b on b.id = bs.booking_id and b.status = 'confirmed'
      group by bs.show_id, bs.seat_id having count(*) > 1`,
  },
  {
    name: 'confirmed-booking-seats-booked',
    rule: 'I2: every seat of a confirmed booking is booked to it',
    sql: `
      select b.id as booking_id, bs.seat_id
      from bookings b
      join booking_seats bs on bs.booking_id = b.id
      join show_seats ss on ss.show_id = bs.show_id and ss.seat_id = bs.seat_id
      where b.status = 'confirmed'
        and (ss.status <> 'booked' or ss.booking_id is distinct from b.id)`,
  },
  {
    name: 'confirmed-booking-tickets',
    rule: 'I2: a confirmed booking has exactly one live ticket per seat',
    sql: `
      select b.id as booking_id, bs.seat_id
      from bookings b
      join booking_seats bs on bs.booking_id = b.id
      left join tickets t
        on t.booking_id = b.id and t.seat_id = bs.seat_id and t.status <> 'void'
      where b.status = 'confirmed'
      group by b.id, bs.seat_id having count(t.id) <> 1`,
  },
  {
    name: 'no-stray-tickets',
    rule: 'I2: a live ticket belongs to a confirmed booking and one of its seats',
    sql: `
      select t.id as ticket_id, t.booking_id
      from tickets t
      join bookings b on b.id = t.booking_id
      left join booking_seats bs on bs.booking_id = t.booking_id and bs.seat_id = t.seat_id
      where t.status <> 'void' and (b.status <> 'confirmed' or bs.seat_id is null)`,
  },
  {
    name: 'booking-total-matches-seats',
    rule: 'I3: a booking total is the sum of its seat prices',
    sql: `
      select b.id as booking_id
      from bookings b
      left join booking_seats bs on bs.booking_id = b.id
      group by b.id having b.total_paise <> coalesce(sum(bs.price_paise), 0)`,
  },
  {
    name: 'confirmed-booking-paid-once',
    rule: 'I3: a confirmed booking has one applied payment of exactly its total',
    sql: `
      select b.id as booking_id
      from bookings b
      left join payments p
        on p.booking_id = b.id and p.status = 'captured' and not p.is_duplicate
      where b.status = 'confirmed'
      group by b.id
      having count(p.id) <> 1 or sum(p.amount_paise) <> b.total_paise`,
  },
  {
    name: 'money-is-accounted-for',
    rule: 'I3: a captured payment either bought seats or has a refund',
    sql: `
      select p.id as payment_id, p.booking_id
      from payments p
      join bookings b on b.id = p.booking_id
      left join refunds r on r.payment_id = p.id
      where p.status = 'captured' and r.id is null
        and (p.is_duplicate or b.status <> 'confirmed')`,
  },
  {
    name: 'refund-matches-payment',
    rule: 'I3: a refund never exceeds its payment, and agrees with its status',
    sql: `
      select p.id as payment_id
      from payments p
      left join refunds r on r.payment_id = p.id
      where r.amount_paise > p.amount_paise
         or (r.id is not null and p.status not in ('captured', 'refunded'))
         or (p.status = 'refunded') <> coalesce(r.status = 'processed', false)`,
  },
];

export interface InvariantResult {
  name: string;
  rule: string;
  violations: number;
  /** A few of the offending rows, to start looking from. */
  examples: Record<string, string>[];
}

/** All checks read one snapshot, so a request that commits meanwhile cannot confuse them. */
export async function checkInvariants(pool: Pool): Promise<InvariantResult[]> {
  const client = await pool.connect();
  try {
    await client.query('begin isolation level repeatable read read only');
    const results: InvariantResult[] = [];
    for (const { name, rule, sql } of INVARIANTS) {
      const { rows } = await client.query<Record<string, string>>(sql);
      results.push({ name, rule, violations: rows.length, examples: rows.slice(0, 3) });
    }
    return results;
  } finally {
    await client.query('rollback');
    client.release();
  }
}

export function formatResults(results: InvariantResult[]): string {
  return results
    .map(({ name, rule, violations, examples }) =>
      violations === 0
        ? `  ok    ${name}: ${rule}`
        : `  FAIL  ${name}: ${rule}\n        ${String(violations)} row(s), e.g. ${JSON.stringify(examples)}`,
    )
    .join('\n');
}
