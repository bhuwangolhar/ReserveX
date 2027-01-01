import type { BookingStatus, RefundStatus } from '@reservex/shared';

export const STATUS_LABELS: Record<BookingStatus, string> = {
  pending_payment: 'Awaiting payment',
  confirmed: 'Confirmed',
  cancelled: 'Cancelled',
  expired: 'Expired',
  failed: 'Failed',
  refunded: 'Refunded',
};

export const REFUND_LABELS: Record<RefundStatus, string> = {
  pending: 'Refund in progress',
  processed: 'Refunded to your payment method',
  failed: 'Refund failed. Contact support.',
};
