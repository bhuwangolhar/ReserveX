import { describe, expect, it } from 'vitest';
import { createLogger } from '../logger';

function logged(err: unknown): string {
  const lines: string[] = [];
  const logger = createLogger(
    { LOG_LEVEL: 'info', NODE_ENV: 'production' },
    { write: (line: string) => lines.push(line) },
  );
  logger.warn({ err }, 'Something failed');
  return lines.join('');
}

describe('errors in logs', () => {
  it('drops the recipients of a failed email and hides addresses in the text', () => {
    const err = Object.assign(new Error('550 <asha@example.com>: mailbox unavailable'), {
      code: 'EENVELOPE',
      rejected: ['asha@example.com'],
      response: '550 asha@example.com unknown',
    });

    const line = logged(err);

    expect(line).not.toContain('asha');
    expect(line).toContain('550 <[email]>: mailbox unavailable');
    expect(line).toContain('EENVELOPE');
  });

  it('drops the command of a Redis error, which can name a client address', () => {
    const err = Object.assign(new Error('ERR max number of clients reached'), {
      command: { name: 'eval', args: ['reservex:limit:auth:203.0.113.9'] },
    });

    expect(logged(err)).not.toContain('203.0.113.9');
  });

  it('hides tokens and passwords that a message repeats', () => {
    const line = logged(
      new Error(
        'redis://default:s3cretpass@cache:6379 refused eyJhbGciOi.eyJzdWIiOiIx.c2lnbmF0dXJl',
      ),
    );

    expect(line).not.toContain('s3cretpass');
    expect(line).not.toContain('eyJ');
  });

  it('keeps what is needed to find a database fault, and no row values', () => {
    const err = Object.assign(new Error('duplicate key'), {
      severity: 'ERROR',
      code: '23505',
      constraint: 'uq_users_email',
      detail: 'Key (email)=(asha@example.com) already exists.',
    });

    const line = logged(err);

    expect(line).toContain('uq_users_email');
    expect(line).not.toContain('asha');
  });
});
