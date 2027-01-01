import type { EmailMessage } from '../../common/email/email-sender';

const showTime = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  dateStyle: 'full',
  timeStyle: 'short',
});

/** Carries a link, not the QR code: a forwarded email must not be a ticket. */
export function ticketEmail(details: {
  email: string;
  fullName: string;
  eventTitle: string;
  venueName: string;
  venueCity: string;
  startsAt: Date;
  seats: string[];
  ticketsUrl: string;
}): EmailMessage {
  return {
    to: details.email,
    subject: `Your tickets for ${details.eventTitle}`,
    text: [
      `Hello ${details.fullName},`,
      '',
      'Your booking is confirmed.',
      '',
      details.eventTitle,
      `${showTime.format(details.startsAt)} IST`,
      `${details.venueName}, ${details.venueCity}`,
      `Seats: ${details.seats.join(', ')}`,
      '',
      `Sign in to show your QR tickets: ${details.ticketsUrl}`,
    ].join('\n'),
  };
}
