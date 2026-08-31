import { ConfigService } from '@nestjs/config';
import { IQueueService } from './queue.interface';
import { InlineQueueService } from './inline-queue.service';
import { BullMqQueueService } from './bullmq-queue.service';

// Takes the DI-managed InlineQueueService instance (not `new`s one) so
// that when QUEUE_DRIVER=inline, QUEUE_SERVICE and the InlineQueueService
// provider resolve to the *same* object — critical here because it holds
// meaningful state (registered handlers, in-flight jobs). Two separate
// instances would mean whatever registers processors / adds jobs via
// QUEUE_SERVICE is invisible to anything (like e2e tests' waitForIdle())
// that injects InlineQueueService directly. See queue.module.ts.
export function queueServiceFactory(
  config: ConfigService,
  inlineQueueService: InlineQueueService,
): IQueueService {
  const driver = config.get<string>('QUEUE_DRIVER') ?? 'inline';
  switch (driver) {
    case 'bullmq':
      return new BullMqQueueService(config);
    case 'inline':
      return inlineQueueService;
    default:
      throw new Error(`Unknown QUEUE_DRIVER: "${driver}" (expected "inline" or "bullmq")`);
  }
}
