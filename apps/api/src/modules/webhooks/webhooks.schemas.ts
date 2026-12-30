import { z } from 'zod';

const id = z.string().min(1).max(100);

/** Only what we act on. Razorpay sends much more, including contact details. */
export const webhookBodySchema = z.object({
  event: z.string().min(1).max(100),
  /** When the event happened, in Unix seconds. Covered by the signature, unlike the headers. */
  created_at: z.number().int().positive().nullish(),
  payload: z.object({
    payment: z
      .object({
        entity: z.object({
          id,
          order_id: id.nullish(),
          amount: z.number().int(),
          /** Unix seconds. */
          created_at: z.number().int().positive().nullish(),
          error_code: z.string().nullish(),
          error_reason: z.string().nullish(),
        }),
      })
      .optional(),
    refund: z.object({ entity: z.object({ id, payment_id: id }) }).optional(),
  }),
});

export type WebhookBody = z.infer<typeof webhookBodySchema>;

/** What payment_events keeps: ids and amounts, no personal data. */
export interface StoredEvent {
  paymentId?: string | undefined;
  orderId?: string | null | undefined;
  refundId?: string | undefined;
  amountPaise?: number | undefined;
}
