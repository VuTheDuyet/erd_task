import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { QUEUE_SERVICE } from './queue.interface';
import { queueServiceFactory } from './queue.factory';
import { InlineQueueService } from './inline-queue.service';

@Global()
@Module({
  providers: [
    // Constructed by Nest's DI (not the factory below) so it's the same
    // instance the factory hands back for QUEUE_SERVICE when
    // QUEUE_DRIVER=inline — see queue.factory.ts.
    InlineQueueService,
    {
      provide: QUEUE_SERVICE,
      inject: [ConfigService, InlineQueueService],
      useFactory: queueServiceFactory,
    },
  ],
  exports: [QUEUE_SERVICE, InlineQueueService],
})
export class QueueModule {}
