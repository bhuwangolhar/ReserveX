import { createTransport, type Transporter } from 'nodemailer';
import type { EmailSender } from './email-sender';

/** Plain SMTP without authentication: for Mailpit on a developer machine. */
export function createSmtpTransport(host: string, port: number): Transporter {
  return createTransport({
    host,
    port,
    secure: false,
    connectionTimeout: 5_000,
    greetingTimeout: 5_000,
    socketTimeout: 10_000,
  });
}

export function createSmtpEmailSender(transport: Transporter, from: string): EmailSender {
  return {
    async send(message) {
      await transport.sendMail({ from, ...message });
    },
  };
}
