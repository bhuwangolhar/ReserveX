import type { Logger } from 'pino';
import { z } from 'zod';
import type { JobHandlers, JobQueue } from '../../common/queue/job-queue';
import { createTicketMailer } from './tickets.service';

export const TICKET_EMAIL_JOB = 'tickets.email';

const payload = z.object({ bookingId: z.uuid() });

export function scheduleTicketEmail(jobs: JobQueue, logger: Logger, bookingId: string): void {
  jobs
    .enqueue(TICKET_EMAIL_JOB, { bookingId }, { jobId: `ticket-email-${bookingId}` })
    .catch((err: unknown) => {
      logger.warn({ err }, 'Could not queue a ticket email; the sweeper will send it');
    });
}

export function createTicketJobs(dependencies: Parameters<typeof createTicketMailer>[0]) {
  const mailer = createTicketMailer(dependencies);
  const handlers: JobHandlers = {
    async [TICKET_EMAIL_JOB](data) {
      await mailer.send(payload.parse(data).bookingId);
    },
  };
  return { handlers, sweep: () => mailer.sendMissed() };
}
