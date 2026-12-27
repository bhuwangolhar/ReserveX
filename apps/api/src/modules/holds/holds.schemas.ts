import { createHoldSchema, idParamsSchema } from '@reservex/shared';
import { validate } from '../../common/middleware/validate';

export const createRequest = validate({ params: idParamsSchema, body: createHoldSchema });
export const idRequest = validate({ params: idParamsSchema });
