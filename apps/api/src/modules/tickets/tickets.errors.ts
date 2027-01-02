import { ERROR_CODES, type ErrorCode } from '@reservex/shared';
import { AppError } from '../../common/errors/app-error';

const refused = (code: ErrorCode, message: string, details?: Record<string, unknown>) =>
  new AppError({ statusCode: 409, code, message, ...(details && { details }) });

export const invalidTicketCode = () =>
  new AppError({
    statusCode: 400,
    code: ERROR_CODES.INVALID_TICKET_CODE,
    message: 'This is not a ReserveX ticket code',
  });

export const ticketAlreadyUsed = (usedAt: Date) =>
  refused(ERROR_CODES.TICKET_ALREADY_USED, 'This ticket has already been used', {
    usedAt: usedAt.toISOString(),
  });

export const ticketVoid = () => refused(ERROR_CODES.TICKET_VOID, 'This ticket was cancelled');

export const wrongShow = (startsAt: Date) =>
  refused(ERROR_CODES.WRONG_SHOW, 'This ticket is for another of your shows', {
    startsAt: startsAt.toISOString(),
  });
