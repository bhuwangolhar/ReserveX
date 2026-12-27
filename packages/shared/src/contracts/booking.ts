import { z } from 'zod';
import { BOOKING_STATUSES, PAYMENT_PROVIDERS } from './domain';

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
      })
      .nullable(),
  })
  .meta({ id: 'Booking' });

export type CreateBookingInput = z.infer<typeof createBookingSchema>;
export type VerifyPaymentInput = z.infer<typeof verifyPaymentSchema>;
export type Booking = z.infer<typeof bookingSchema>;
