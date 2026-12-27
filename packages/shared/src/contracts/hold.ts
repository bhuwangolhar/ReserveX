import { z } from 'zod';
import { HOLD_STATUSES } from './domain';

export const MAX_SEATS_PER_HOLD = 6;

// Strict: a price sent by the client is rejected rather than silently ignored (I4).
export const createHoldSchema = z
  .strictObject({
    seatIds: z
      .array(z.uuid().toLowerCase())
      .min(1, 'Choose at least one seat')
      .max(MAX_SEATS_PER_HOLD, `Choose at most ${String(MAX_SEATS_PER_HOLD)} seats`)
      .refine((ids) => new Set(ids).size === ids.length, 'Each seat can be listed once'),
  })
  .meta({ id: 'CreateHoldRequest' });

export const holdSchema = z
  .object({
    id: z.uuid(),
    showId: z.uuid(),
    status: z.enum(HOLD_STATUSES),
    expiresAt: z.iso.datetime(),
    /** The server clock, so a countdown is right even when the device clock is not. */
    serverTime: z.iso.datetime(),
    /** Empty unless the hold is active. */
    seats: z.array(
      z.object({
        seatId: z.uuid(),
        sectionName: z.string(),
        rowLabel: z.string(),
        seatNumber: z.int(),
        pricePaise: z.int(),
      }),
    ),
    totalPaise: z.int(),
  })
  .meta({ id: 'Hold' });

export type CreateHoldInput = z.infer<typeof createHoldSchema>;
export type Hold = z.infer<typeof holdSchema>;
