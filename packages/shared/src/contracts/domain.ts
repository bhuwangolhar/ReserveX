/** The CHECK constraints in the database hold the same lists; a test keeps them in step. */
export const USER_ROLES = ['customer', 'organizer', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const EVENT_STATUSES = ['draft', 'published', 'cancelled'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const SHOW_STATUSES = [
  'scheduled',
  'on_sale',
  'sold_out',
  'cancelled',
  'completed',
] as const;
export type ShowStatus = (typeof SHOW_STATUSES)[number];

export const EVENT_CATEGORIES = ['music', 'comedy', 'theatre', 'sports', 'conference'] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const HOLD_STATUSES = ['active', 'converted', 'released', 'expired'] as const;
export type HoldStatus = (typeof HOLD_STATUSES)[number];

export const SEAT_STATUSES = ['available', 'held', 'booked', 'blocked'] as const;
export type SeatStatus = (typeof SEAT_STATUSES)[number];

export const BOOKING_STATUSES = [
  'pending_payment',
  'confirmed',
  'cancelled',
  'expired',
  'failed',
  'refunded',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const TICKET_STATUSES = ['valid', 'used', 'void'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const PAYMENT_PROVIDERS = ['razorpay', 'fake'] as const;
export type PaymentProvider = (typeof PAYMENT_PROVIDERS)[number];

export const PAYMENT_STATUSES = ['created', 'captured', 'failed', 'refunded'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const REFUND_STATUSES = ['pending', 'processed', 'failed'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

/** A customer may cancel until this long before the show starts. */
export const CANCELLATION_CUTOFF_HOURS = 24;
