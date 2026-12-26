import { eventListQuerySchema, idParamsSchema, pageQuerySchema } from '@reservex/shared';
import { validate } from '../../common/middleware/validate';

export const listRequest = validate({ query: eventListQuerySchema });
export const pageRequest = validate({ query: pageQuerySchema });
export const idRequest = validate({ params: idParamsSchema });
