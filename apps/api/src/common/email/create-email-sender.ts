import type { Logger } from 'pino';
import type { Env } from '../../config/env';
import type { EmailSender } from './email-sender';
import { createFakeEmailSender } from './fake-email-sender';
import { createSmtpEmailSender, createSmtpTransport } from './smtp-email-sender';

export function createEmailSender(
  env: Pick<Env, 'EMAIL_PROVIDER' | 'SMTP_HOST' | 'SMTP_PORT' | 'EMAIL_FROM'>,
  logger: Logger,
): EmailSender {
  if (env.EMAIL_PROVIDER === 'fake') return createFakeEmailSender(logger);
  // env validation guarantees SMTP_HOST when the provider is smtp.
  if (!env.SMTP_HOST) throw new Error('SMTP_HOST is required');
  return createSmtpEmailSender(createSmtpTransport(env.SMTP_HOST, env.SMTP_PORT), env.EMAIL_FROM);
}
