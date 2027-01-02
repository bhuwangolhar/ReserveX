import { ERROR_CODES } from '@reservex/shared';
import { AppError } from '../../common/errors/app-error';

export const seatsUnavailable = (seatIds: string[]) =>
  new AppError({
    statusCode: 409,
    code: ERROR_CODES.SEATS_UNAVAILABLE,
    message: 'Some of these seats were just taken. Choose again.',
    details: { seatIds },
  });

export const holdAlreadyActive = (holdId: string | undefined) =>
  new AppError({
    statusCode: 409,
    code: ERROR_CODES.HOLD_ALREADY_ACTIVE,
    message: 'You already hold seats for this show. Release them first.',
    details: { holdId },
  });

export const salesNotOpen = (salesOpenAt: Date) =>
  new AppError({
    statusCode: 409,
    code: ERROR_CODES.SALES_NOT_OPEN,
    message: 'Booking for this show has not opened yet',
    details: { salesOpenAt: salesOpenAt.toISOString() },
  });

export const tooManyHolds = (limit: number) =>
  new AppError({
    statusCode: 409,
    code: ERROR_CODES.TOO_MANY_HOLDS,
    message: `You can hold seats for ${String(limit)} shows at a time. Pay for or release one first.`,
    details: { limit },
  });
