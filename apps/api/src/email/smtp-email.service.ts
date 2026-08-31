import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { IEmailService, SendEmailInput } from './email.interface';
import { renderEmailTemplate } from './template-renderer.util';

// Real SMTP implementation via nodemailer — not exercised end-to-end in
// this environment (no SMTP credentials configured), covered by a mocked
// unit test (smtp-email.service.spec.ts) instead, same approach as
// MinioStorageService in Phase 4.
@Injectable()
export class SmtpEmailService implements IEmailService {
  private readonly logger = new Logger(SmtpEmailService.name);
  private readonly transporter: nodemailer.Transporter;
  private readonly from: string;

  constructor(private readonly config: ConfigService) {
    this.from = this.config.get<string>('EMAIL_FROM') ?? 'no-reply@example.com';
    this.transporter = nodemailer.createTransport({
      host: this.config.get<string>('SMTP_HOST'),
      port: Number(this.config.get<string>('SMTP_PORT') ?? '587'),
      auth: {
        user: this.config.get<string>('SMTP_USER'),
        pass: this.config.get<string>('SMTP_PASS'),
      },
    });
  }

  async sendEmail(input: SendEmailInput): Promise<void> {
    const html = renderEmailTemplate(input.template, input.data);
    await this.transporter.sendMail({
      from: this.from,
      to: input.to,
      subject: input.subject,
      html,
    });
    this.logger.log(`[email:${input.template}] sent to=${input.to}`);
  }
}
