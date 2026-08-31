import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { IQueueService, JobHandler, JobOptions } from './queue.interface';

// Real BullMQ + Redis implementation — not exercised end-to-end in this
// environment (no local Redis to connect to), but the same
// IQueueService contract as InlineQueueService, and covered by a mocked
// unit test (bullmq-queue.service.spec.ts), same approach as
// minio-storage.service.spec.ts in Phase 4.
@Injectable()
export class BullMqQueueService implements IQueueService, OnModuleDestroy {
  private readonly logger = new Logger(BullMqQueueService.name);
  private readonly connection: Redis;
  private readonly queues = new Map<string, Queue>();
  private readonly workers = new Map<string, Worker>();
  private readonly handlers = new Map<string, Map<string, JobHandler<unknown>>>();

  constructor(private readonly config: ConfigService) {
    const url = this.config.get<string>('REDIS_URL') ?? 'redis://localhost:6379';
    this.connection = new Redis(url, { maxRetriesPerRequest: null });
  }

  registerProcessor<T>(queue: string, jobName: string, handler: JobHandler<T>): void {
    if (!this.handlers.has(queue)) {
      this.handlers.set(queue, new Map());
    }
    this.handlers.get(queue)!.set(jobName, handler as JobHandler<unknown>);
    this.ensureWorker(queue);
  }

  async add<T>(queue: string, jobName: string, data: T, options?: JobOptions): Promise<void> {
    const q = this.ensureQueue(queue);
    await q.add(jobName, data, {
      attempts: options?.attempts ?? 3,
      backoff: { type: 'exponential', delay: options?.backoffMs ?? 1000 },
    });
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([...this.workers.values()].map((w) => w.close()));
    await Promise.all([...this.queues.values()].map((q) => q.close()));
    this.connection.disconnect();
  }

  private ensureQueue(queue: string): Queue {
    let q = this.queues.get(queue);
    if (!q) {
      q = new Queue(queue, { connection: this.connection });
      this.queues.set(queue, q);
    }
    return q;
  }

  private ensureWorker(queue: string): void {
    if (this.workers.has(queue)) return;
    const worker = new Worker(
      queue,
      async (job) => {
        const handler = this.handlers.get(queue)?.get(job.name);
        if (!handler) {
          this.logger.error(`No processor registered for ${queue}/${job.name}`);
          return;
        }
        await handler(job.data);
      },
      { connection: this.connection },
    );
    worker.on('failed', (job, err) => {
      this.logger.error(`Job ${queue}/${job?.name} failed: ${err.message}`, err.stack);
    });
    this.workers.set(queue, worker);
  }
}
