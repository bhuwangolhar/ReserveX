import type { BookingStatus, BookingTickets, TicketStatus } from '@reservex/shared';
import type { DbExecutor } from '../../common/unit-of-work';

export interface NewTicket {
  id: string;
  bookingId: string;
  showId: string;
  seatId: string;
  qrToken: string;
}

interface BookingDetailRow {
  status: BookingStatus;
  startsAt: Date;
  eventTitle: string;
  venueName: string;
  venueCity: string;
  venueAddress: string;
  email: string;
  fullName: string;
}

interface CheckedInRow {
  ticketId: string;
  sectionName: string;
  rowLabel: string;
  seatNumber: number;
  usedAt: Date;
}

export function createTicketsRepository(db: DbExecutor) {
  return {
    async insert(tickets: NewTicket[]): Promise<void> {
      await db.ticket.createMany({ data: tickets });
    },

    async voidForBookings(bookingIds: string[]): Promise<void> {
      await db.$executeRaw`
        update tickets set status = 'void'
        where booking_id = any(${bookingIds}::uuid[]) and status <> 'void'`;
    },

    /**
     * Locks the booking's tickets until commit, so no check-in can slip in between this answer and
     * the cancellation that relies on it.
     */
    async hasUsed(bookingId: string): Promise<boolean> {
      const rows = await db.$queryRaw<{ status: TicketStatus }[]>`
        select status from tickets where booking_id = ${bookingId}::uuid order by id for update`;
      return rows.some((row) => row.status === 'used');
    },

    /**
     * Algorithm 8. One conditional update: of two parallel scans, only one finds the ticket still
     * valid. Undefined unless it is a valid ticket of this show and the show is this organizer's.
     */
    async checkIn(ticketId: string, showId: string, organizerId: string) {
      const [row] = await db.$queryRaw<CheckedInRow[]>`
        update tickets t
        set status = 'used', used_at = now(), checked_in_by = ${organizerId}::uuid
        from shows s, events e, seats se, sections sc
        where t.id = ${ticketId}::uuid and t.status = 'valid' and t.show_id = ${showId}::uuid
          and s.id = t.show_id and e.id = s.event_id and e.organizer_id = ${organizerId}::uuid
          and se.id = t.seat_id and sc.id = se.section_id
        returning t.id as "ticketId", sc.name as "sectionName", se.row_label as "rowLabel",
                  se.seat_number as "seatNumber", t.used_at as "usedAt"`;
      return row;
    },

    /** Why a check-in was refused. Another organizer's ticket does not exist. */
    async findForOrganizer(ticketId: string, organizerId: string) {
      const [row] = await db.$queryRaw<
        { status: TicketStatus; showId: string; usedAt: Date | null; startsAt: Date }[]
      >`
        select t.status, t.show_id as "showId", t.used_at as "usedAt", s.starts_at as "startsAt"
        from tickets t
        join shows s on s.id = t.show_id
        join events e on e.id = s.event_id
        where t.id = ${ticketId}::uuid and e.organizer_id = ${organizerId}::uuid`;
      return row;
    },

    /** With `userId`, only that user's booking is found. */
    async findBooking(bookingId: string, userId?: string): Promise<BookingDetailRow | undefined> {
      const [row] = await db.$queryRaw<BookingDetailRow[]>`
        select b.status, s.starts_at as "startsAt", e.title as "eventTitle",
               v.name as "venueName", v.city as "venueCity", v.address as "venueAddress",
               u.email::text as email, u.full_name as "fullName"
        from bookings b
        join users u on u.id = b.user_id
        join shows s on s.id = b.show_id
        join events e on e.id = s.event_id
        join venues v on v.id = s.venue_id
        where b.id = ${bookingId}::uuid
          and (${userId ?? null}::uuid is null or b.user_id = ${userId ?? null}::uuid)`;
      return row;
    },

    list(bookingId: string): Promise<BookingTickets['tickets']> {
      return db.$queryRaw<BookingTickets['tickets']>`
        select t.id, sc.name as "sectionName", se.row_label as "rowLabel",
               se.seat_number as "seatNumber", t.status, t.qr_token as "qrToken"
        from tickets t
        join seats se on se.id = t.seat_id
        join sections sc on sc.id = se.section_id
        where t.booking_id = ${bookingId}::uuid
        order by se.y, se.x`;
    },

    async isEmailDue(bookingId: string): Promise<boolean> {
      const rows = await db.$queryRaw<unknown[]>`
        select 1 from bookings
        where id = ${bookingId}::uuid and status = 'confirmed' and ticket_email_sent_at is null`;
      return rows.length > 0;
    },

    async markEmailed(bookingId: string): Promise<void> {
      await db.$executeRaw`
        update bookings set ticket_email_sent_at = now() where id = ${bookingId}::uuid`;
    },

    /** Confirmed a while ago, today, and still without their email: the job was lost. */
    async unsentEmails(limit: number): Promise<string[]> {
      const rows = await db.$queryRaw<{ id: string }[]>`
        select id from bookings
        where status = 'confirmed' and ticket_email_sent_at is null
          and confirmed_at < now() - interval '5 minutes'
          and confirmed_at > now() - interval '24 hours'
        order by confirmed_at limit ${limit}`;
      return rows.map((row) => row.id);
    },
  };
}
