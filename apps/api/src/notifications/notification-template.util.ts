import { NotificationType } from '@prisma/client';
import { EmailTemplate } from '../email/email.interface';

// Not every notification type has an email counterpart yet (deadline
// reminders aren't wired up to any trigger in this phase) — returning
// null means "in-app only, skip the email", not an error.
const TEMPLATE_BY_TYPE: Partial<Record<NotificationType, EmailTemplate>> = {
  REQUEST_SUBMITTED: 'request-submitted',
  REQUEST_ASSIGNED: 'request-assigned',
  REQUEST_REASSIGNED: 'request-assigned',
  STATUS_CHANGED: 'status-changed',
  NEW_MESSAGE: 'new-message',
  MENTION: 'new-message',
};

export function notificationTypeToTemplate(type: NotificationType): EmailTemplate | null {
  return TEMPLATE_BY_TYPE[type] ?? null;
}
