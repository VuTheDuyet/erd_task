import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EMAIL_SERVICE } from './email.interface';
import { emailServiceFactory } from './email.factory';
import { LogEmailService } from './log-email.service';

@Global()
@Module({
  providers: [
    // Exposed directly so tests can inspect .sentEmails (only meaningful
    // when EMAIL_DRIVER=log, the default here) — same pattern as
    // LocalDiskStorageService / InlineQueueService. Constructed by Nest's
    // DI so the factory below can reuse this exact instance.
    LogEmailService,
    {
      provide: EMAIL_SERVICE,
      inject: [ConfigService, LogEmailService],
      useFactory: emailServiceFactory,
    },
  ],
  exports: [EMAIL_SERVICE, LogEmailService],
})
export class EmailModule {}
