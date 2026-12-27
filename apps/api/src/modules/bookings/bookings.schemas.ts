import { createBookingSchema, idParamsSchema } from '@reservex/shared';
import { validate } from '../../common/middleware/validate';

export const createRequest = validate({ body: createBookingSchema });
export const idRequest = validate({ params: idParamsSchema });
