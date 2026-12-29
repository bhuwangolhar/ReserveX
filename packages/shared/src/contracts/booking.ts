import { z } from 'zod';
import { BOOKING_STATUSES, PAYMENT_PROVIDERS, REFUND_STATUSES, TICKET_STATUSES } from './domain';

// Strict: a price or a seat list from the client is rejected; both come from the hold (I4).
export const createBookingSchema = z
  .strictObject({ holdId: z.uuid().toLowerCase() })
  .meta({ id: 'CreateBookingRequest' });

/** The three values Razorpay Checkout hands to the browser, under their own names. */
export const verifyPaymentSchema = z
  .strictObject({
    razorpay_payment_id: z.string().min(1).max(100),
    razorpay_order_id: z.string().min(1).max(100),
    razorpay_signature: z.string().min(1).max(200),
  })
  .meta({ id: 'VerifyPaymentRequest' });

export const bookingSchema = z
  .object({
    id: z.uuid(),
    showId: z.uuid(),
    holdId: z.uuid(),
    status: z.enum(BOOKING_STATUSES),
    totalPaise: z.int(),
    /** When the seats stop being reserved for this booking. */
    expiresAt: z.iso.datetime(),
    serverTime: z.iso.datetime(),
    seats: z.array(
      z.object({
        seatId: z.uuid(),
        sectionName: z.string(),
        rowLabel: z.string(),
        seatNumber: z.int(),
        pricePaise: z.int(),
      }),
    ),
    /** The provider order to pay. Null when there is none yet. */
    payment: z
      .object({
        provider: z.enum(PAYMENT_PROVIDERS),
        orderId: z.string(),
        amountPaise: z.int(),
        currency: z.literal('INR'),
        /** The public key id checkout needs. Null for the fake provider. */
        keyId: z.string().nullable(),
      })
      .nullable(),
  })
  .meta({ id: 'Booking' });

export type CreateBookingInput = z.infer<typeof createBookingSchema>;
export type VerifyPaymentInput = z.infer<typeof verifyPaymentSchema>;
export type Booking = z.infer<typeof bookingSchema>;

const showSummarySchema = z.object({
  startsAt: z.iso.datetime(),
  eventTitle: z.string(),
  venueName: z.string(),
  venueCity: z.string(),
});

export const myBookingSchema = z
  .object({
    id: z.uuid(),
    status: z.enum(BOOKING_STATUSES),
    totalPaise: z.int(),
    createdAt: z.iso.datetime(),
    show: showSummarySchema,
    /** Seat labels such as "A12". */
    seats: z.array(z.string()),
    /** Confirmed, and the cancellation window is still open. */
    canCancel: z.boolean(),
    /** Null when nothing is being paid back. */
    refundStatus: z.enum(REFUND_STATUSES).nullable(),
  })
  .meta({ id: 'MyBooking' });

export const myBookingListSchema = z
  .object({ items: z.array(myBookingSchema), nextCursor: z.string().nullable() })
  .meta({ id: 'MyBookingList' });

export const bookingTicketsSchema = z
  .object({
    bookingId: z.uuid(),
    status: z.enum(BOOKING_STATUSES),
    show: showSummarySchema.extend({ venueAddress: z.string() }),
    /** Empty until the booking is confirmed. */
    tickets: z.array(
      z.object({
        id: z.uuid(),
        sectionName: z.string(),
        rowLabel: z.string(),
        seatNumber: z.int(),
        status: z.enum(TICKET_STATUSES),
        /** What the QR code holds. Whoever has it can enter. */
        qrToken: z.string(),
      }),
    ),
  })
  .meta({ id: 'BookingTickets' });

export type MyBooking = z.infer<typeof myBookingSchema>;
export type MyBookingList = z.infer<typeof myBookingListSchema>;
export type BookingTickets = z.infer<typeof bookingTicketsSchema>;

// ---- Admin ----

export const adminRefundSchema = z
  .object({
    bookingId: z.uuid(),
    status: z.enum(BOOKING_STATUSES),
    refundStatus: z.enum(REFUND_STATUSES).nullable(),
  })
  .meta({ id: 'AdminRefund' });

export const eventCancellationSchema = z
  .object({ eventId: z.uuid(), cancelledBookings: z.int() })
  .meta({ id: 'EventCancellation' });

export type AdminRefund = z.infer<typeof adminRefundSchema>;
export type EventCancellation = z.infer<typeof eventCancellationSchema>;

// ---- Check-in ----

export const checkInSchema = z
  .strictObject({
    showId: z.uuid().toLowerCase(),
    /** What the QR code holds, or the same text typed by hand. */
    qrToken: z.string().trim().min(1).max(200),
  })
  .meta({ id: 'CheckInRequest' });

export const checkInResultSchema = z
  .object({
    ticketId: z.uuid(),
    sectionName: z.string(),
    rowLabel: z.string(),
    seatNumber: z.int(),
    checkedInAt: z.iso.datetime(),
  })
  .meta({ id: 'CheckInResult' });

export type CheckInInput = z.infer<typeof checkInSchema>;
export type CheckInResult = z.infer<typeof checkInResultSchema>;
