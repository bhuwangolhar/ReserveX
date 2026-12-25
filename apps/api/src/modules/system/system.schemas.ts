import { metadataParamsSchema, metadataQuerySchema } from '@reservex/shared';
import { validate } from '../../common/middleware/validate';

export const getMetadataRequest = validate({
  params: metadataParamsSchema,
  query: metadataQuerySchema,
});
