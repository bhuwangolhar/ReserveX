import { createShowSchema, idParamsSchema, updateShowSchema } from '@reservex/shared';
import { validate } from '../../common/middleware/validate';

export const createRequest = validate({ params: idParamsSchema, body: createShowSchema });
export const updateRequest = validate({ params: idParamsSchema, body: updateShowSchema });
export const idRequest = validate({ params: idParamsSchema });
