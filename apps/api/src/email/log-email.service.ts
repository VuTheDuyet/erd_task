import { Injectable, Logger } from '@nestjs/common';
import { IEmailService, SendEmailInput, SentEmail } from './email.interface';
import { renderEmailTemplate } from './template-renderer.util';

// Default driver in this environment (no SMTP server configured — see
// the Phase 5 plan). Renders the real EJS template (not a mock) and logs
// it, keeping every sent email in memory so tests/dev can inspect exactly
// what would have been sent — the same "console backend" pattern
// Django/Rails use for local development, not a stub.
@Injectable()
export class LogEmailService implements IEmailService {
  private readonly logger = new Logger(LogEmailService.name);
  private readonly sent: SentEmail[] = [];

  async sendEmail(input: SendEmailInput): Promise<void> {
    const html = renderEmailTemplate(input.template, input.data);
    const record: SentEmail = { ...input, html, sentAt: new Date() };
    this.sent.push(record);
    this.logger.log(`[email:${input.template}] to=${input.to} subject="${input.subject}"`);
  }

  get sentEmails(): readonly SentEmail[] {
    return this.sent;
  }

  clear(): void {
    this.sent.length = 0;
  }
}
