import { ConfigService } from '@nestjs/config';
import { IEmailService } from './email.interface';
import { LogEmailService } from './log-email.service';
import { SmtpEmailService } from './smtp-email.service';

// Takes the DI-managed LogEmailService instance (not `new`s one) so that
// when EMAIL_DRIVER=log, EMAIL_SERVICE and the LogEmailService provider
// injected directly in tests resolve to the *same* object — otherwise
// .sentEmails would always read empty from the wrong instance. See
// queue.factory.ts for the exact bug this pattern avoids.
export function emailServiceFactory(
  config: ConfigService,
  logEmailService: LogEmailService,
): IEmailService {
  const driver = config.get<string>('EMAIL_DRIVER') ?? 'log';
  switch (driver) {
    case 'smtp':
      return new SmtpEmailService(config);
    case 'log':
      return logEmailService;
    default:
      throw new Error(`Unknown EMAIL_DRIVER: "${driver}" (expected "log" or "smtp")`);
  }
}
