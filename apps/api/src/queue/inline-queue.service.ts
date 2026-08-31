import { Injectable, Logger } from '@nestjs/common';
import { IQueueService, JobHandler, JobOptions } from './queue.interface';
import { withRetry } from './retry.util';

// Default driver in this environment (no Redis available — see the
// Phase 5 plan). Same IQueueService contract as BullMqQueueService: a
// real handler registry and real retry-with-backoff, just running
// in-process instead of via a Redis-backed worker.
@Injectable()
export class InlineQueueService implements IQueueService {
  private readonly logger = new Logger(InlineQueueService.name);
  private readonly handlers = new Map<string, JobHandler<unknown>>();
  private readonly inFlight = new Set<Promise<void>>();

  registerProcessor<T>(queue: string, jobName: string, handler: JobHandler<T>): void {
    this.handlers.set(this.key(queue, jobName), handler as JobHandler<unknown>);
  }

  // Fire-and-forget: callers never await this in a request path (that
  // would defeat the point of a queue — see docs decision in the Phase 5
  // plan), so failures can't propagate back to the HTTP response. They're
  // logged instead, satisfying "LOG mọi lỗi queue để debug".
  async add<T>(queue: string, jobName: string, data: T, options?: JobOptions): Promise<void> {
    const handler = this.handlers.get(this.key(queue, jobName));
    if (!handler) {
      this.logger.error(`No processor registered for ${queue}/${jobName}`);
      return;
    }

    const job = new Promise<void>((resolve) => {
      setImmediate(() => {
        withRetry(() => handler(data), { attempts: options?.attempts ?? 3, backoffMs: options?.backoffMs ?? 1000 })
          .catch((error) => {
            this.logger.error(`Job ${queue}/${jobName} failed after retries: ${(error as Error)?.message}`, (error as Error)?.stack);
          })
          .finally(() => {
            this.inFlight.delete(job);
            resolve();
          });
      });
    });
    this.inFlight.add(job);
  }

  // Test-only helper: waits for every job currently in flight to settle,
  // so e2e tests can assert on side effects deterministically instead of
  // sleeping.
  async waitForIdle(): Promise<void> {
    while (this.inFlight.size > 0) {
      await Promise.all([...this.inFlight]);
    }
  }

  private key(queue: string, jobName: string): string {
    return `${queue}:${jobName}`;
  }
}
