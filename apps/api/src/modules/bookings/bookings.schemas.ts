import {
  createBookingSchema,
  idParamsSchema,
  pageQuerySchema,
  verifyPaymentSchema,
} from '@reservex/shared';
import { validate } from '../../common/middleware/validate';

export const createRequest = validate({ body: createBookingSchema });
export const idRequest = validate({ params: idParamsSchema });
export const verifyRequest = validate({ params: idParamsSchema, body: verifyPaymentSchema });
export const listRequest = validate({ query: pageQuerySchema });
