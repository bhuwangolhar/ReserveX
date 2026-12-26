import { createEventSchema, idParamsSchema, updateEventSchema } from '@reservex/shared';
import { validate } from '../../common/middleware/validate';

export const createRequest = validate({ body: createEventSchema });
export const updateRequest = validate({ params: idParamsSchema, body: updateEventSchema });
export const idRequest = validate({ params: idParamsSchema });
