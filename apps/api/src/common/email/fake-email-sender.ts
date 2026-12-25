import type { Logger } from 'pino';
import type { EmailMessage, EmailSender } from './email-sender';

const KEEP = 100;

/** Sends nothing. Used by tests and on hosts that block SMTP. */
export function createFakeEmailSender(logger: Logger) {
  const sent: EmailMessage[] = [];
  return {
    sent,
    send(message) {
      sent.push(message);
      if (sent.length > KEEP) sent.shift();
      // No recipient or body: logs never hold personal data.
      logger.info({ subject: message.subject }, 'Email not sent (fake sender)');
      return Promise.resolve();
    },
  } satisfies EmailSender & { sent: EmailMessage[] };
}
