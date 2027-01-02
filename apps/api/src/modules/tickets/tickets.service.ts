import type { BookingTickets, CheckInInput, CheckInResult } from '@reservex/shared';
import type { Logger } from 'pino';
import type { EmailSender } from '../../common/email/email-sender';
import { NotFoundError } from '../../common/errors/app-error';
import { toLogSafeError } from '../../common/errors/log-safe-error';
import type { Database } from '../../db/client';
import { ticketEmail } from './tickets.email';
import { invalidTicketCode, ticketAlreadyUsed, ticketVoid, wrongShow } from './tickets.errors';
import { createTicketsRepository } from './tickets.repository';
import { readQrToken } from './tickets.tokens';

const BATCH = 50;

export function createTicketsService(db: Database, qrSecret: string) {
  const tickets = createTicketsRepository(db);

  return {
    async forBooking(userId: string, bookingId: string): Promise<BookingTickets> {
      const booking = await tickets.findBooking(bookingId, userId);
      if (!booking) throw new NotFoundError('Booking not found');
      const { status, startsAt, eventTitle, venueName, venueCity, venueAddress } = booking;
      return {
        bookingId,
        status,
        show: {
          startsAt: startsAt.toISOString(),
          eventTitle,
          venueName,
          venueCity,
          venueAddress,
        },
        tickets: await tickets.list(bookingId),
      };
    },

    async checkIn(organizerId: string, { showId, qrToken }: CheckInInput): Promise<CheckInResult> {
      // A forged code costs one HMAC and never reaches the database.
      const ticketId = readQrToken(qrToken, qrSecret);
      if (!ticketId) throw invalidTicketCode();

      const admitted = await tickets.checkIn(ticketId, showId, organizerId);
      if (admitted) {
        const { usedAt, ...seat } = admitted;
        return { ...seat, checkedInAt: usedAt.toISOString() };
      }
      const ticket = await tickets.findForOrganizer(ticketId, organizerId);
      if (!ticket) throw new NotFoundError('Ticket not found');
      if (ticket.showId !== showId) throw wrongShow(ticket.startsAt);
      if (ticket.status === 'void') throw ticketVoid();
      throw ticketAlreadyUsed(ticket.usedAt!);
    },
  };
}

export function createTicketMailer({
  db,
  email,
  webUrl,
  logger,
}: {
  db: Database;
  email: EmailSender;
  webUrl: string;
  logger: Logger;
}) {
  const tickets = createTicketsRepository(db);

  /** At least once: marked only after sending, so a crash in between sends it again. */
  async function send(bookingId: string): Promise<void> {
    if (!(await tickets.isEmailDue(bookingId))) return;
    const booking = (await tickets.findBooking(bookingId))!;
    const seats = await tickets.list(bookingId);
    await email.send(
      ticketEmail({
        ...booking,
        seats: seats.map((seat) => `${seat.rowLabel}${seat.seatNumber}`),
        ticketsUrl: new URL(`/bookings/${bookingId}/tickets`, webUrl).href,
      }),
    );
    await tickets.markEmailed(bookingId);
  }

  return {
    send,
    async sendMissed(): Promise<void> {
      for (const bookingId of await tickets.unsentEmails(BATCH)) {
        await send(bookingId).catch((err: unknown) => {
          logger.warn({ err: toLogSafeError(err), bookingId }, 'Ticket email not sent');
        });
      }
    },
  };
}
