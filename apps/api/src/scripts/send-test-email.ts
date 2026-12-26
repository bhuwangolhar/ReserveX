import { createEmailSender } from '../common/email/create-email-sender';
import { createLogger } from '../common/logger';
import { loadEnvOrExit } from '../config/load-env';

// Local check that SMTP settings reach Mailpit: http://localhost:8025
const env = loadEnvOrExit();
const logger = createLogger(env);

await createEmailSender(env, logger).send({
  to: 'demo@example.com',
  subject: 'ReserveX test email',
  text: 'If you can read this in Mailpit, email works.',
});
logger.info({ provider: env.EMAIL_PROVIDER }, 'Test email handed to the sender');
