export type EmailTemplate =
  | 'welcome'
  | 'request-submitted'
  | 'request-assigned'
  | 'status-changed'
  | 'new-message';

export interface SendEmailInput {
  to: string;
  subject: string;
  template: EmailTemplate;
  data: Record<string, unknown>;
}

export interface SentEmail extends SendEmailInput {
  html: string;
  sentAt: Date;
}

// Shared contract for every email backend — LogEmailService here (no SMTP
// server configured in this environment), SmtpEmailService for real
// deployments via nodemailer.
export interface IEmailService {
  sendEmail(input: SendEmailInput): Promise<void>;
}

export const EMAIL_SERVICE = 'EMAIL_SERVICE';
