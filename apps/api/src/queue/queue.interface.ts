export type JobHandler<T = unknown> = (data: T) => Promise<void>;

export interface JobOptions {
  attempts?: number;
  backoffMs?: number;
}

// Shared contract for every queue backend — InlineQueueService here (no
// Redis in this environment), BullMqQueueService for real deployments.
// Notifications/activity-log/email code only ever talks to this
// interface, so swapping QUEUE_DRIVER never touches call sites.
export interface IQueueService {
  registerProcessor<T>(queue: string, jobName: string, handler: JobHandler<T>): void;
  add<T>(queue: string, jobName: string, data: T, options?: JobOptions): Promise<void>;
}

export const QUEUE_SERVICE = 'QUEUE_SERVICE';

export const QUEUE_NAMES = {
  EMAIL: 'email-queue',
  NOTIFICATION: 'notification-queue',
  ACTIVITY_LOG: 'activity-log-queue',
} as const;
