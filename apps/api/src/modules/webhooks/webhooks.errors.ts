import { ERROR_CODES } from '@reservex/shared';
import { AppError } from '../../common/errors/app-error';

export const invalidWebhookSignature = () =>
  new AppError({
    statusCode: 400,
    code: ERROR_CODES.INVALID_SIGNATURE,
    message: 'The webhook signature is not valid',
  });

export const invalidWebhook = () =>
  new AppError({
    statusCode: 400,
    code: ERROR_CODES.VALIDATION_ERROR,
    message: 'The webhook could not be read',
  });

export const staleWebhook = () =>
  new AppError({
    statusCode: 400,
    code: ERROR_CODES.VALIDATION_ERROR,
    message: 'The webhook event is too old',
  });
