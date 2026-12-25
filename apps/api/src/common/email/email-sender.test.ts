import { createTransport } from 'nodemailer';
import { describe, expect, it, vi } from 'vitest';
import { buildCapturingLogger } from '../../test/helpers';
import { createFakeEmailSender } from './fake-email-sender';
import { createSmtpEmailSender } from './smtp-email-sender';

const message = { to: 'buyer@example.com', subject: 'Your ticket', text: 'secret-link' };

describe('email senders', () => {
  it('fake: records the message and keeps the recipient out of the logs', async () => {
    const { logger, lines } = buildCapturingLogger();
    const sender = createFakeEmailSender(logger);
    await sender.send(message);

    expect(sender.sent).toEqual([message]);
    expect(lines.join('')).toContain('Your ticket');
    expect(lines.join('')).not.toMatch(/buyer@example\.com|secret-link/);
  });

  it('smtp: passes the message and sender address to the transport', async () => {
    const transport = createTransport({ jsonTransport: true });
    const sendMail = vi.spyOn(transport, 'sendMail');
    await createSmtpEmailSender(transport, 'ReserveX <t@reservex.local>').send(message);

    expect(sendMail).toHaveBeenCalledWith({ from: 'ReserveX <t@reservex.local>', ...message });
  });
});
