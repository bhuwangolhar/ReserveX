import { ERROR_CODES } from '@reservex/shared';
import { AppError } from '../../common/errors/app-error';

export const holdNotActive = () =>
  new AppError({
    statusCode: 409,
    code: ERROR_CODES.HOLD_NOT_ACTIVE,
    message: 'Your hold on these seats has ended. Choose them again.',
  });

export const paymentProviderError = (cause: unknown) =>
  new AppError({
    statusCode: 502,
    code: ERROR_CODES.PAYMENT_PROVIDER_ERROR,
    message: 'The payment service did not respond. Your seats were released.',
    cause,
  });

export const invalidSignature = () =>
  new AppError({
    statusCode: 400,
    code: ERROR_CODES.INVALID_SIGNATURE,
    message: 'The payment could not be verified',
  });

export const bookingNotPayable = () =>
  new AppError({
    statusCode: 409,
    code: ERROR_CODES.BOOKING_NOT_PAYABLE,
    message: 'This booking is not waiting for a payment',
  });

export const notCancellable = (message: string) =>
  new AppError({ statusCode: 409, code: ERROR_CODES.BOOKING_NOT_CANCELLABLE, message });
