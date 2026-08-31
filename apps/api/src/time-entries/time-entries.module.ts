import { Module } from '@nestjs/common';
import { RequestsModule } from '../requests/requests.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RequestTimeEntriesController } from './request-time-entries.controller';
import { TimeEntriesController } from './time-entries.controller';
import { TimeEntriesService } from './time-entries.service';

@Module({
  imports: [RequestsModule, NotificationsModule],
  controllers: [RequestTimeEntriesController, TimeEntriesController],
  providers: [TimeEntriesService],
  exports: [TimeEntriesService],
})
export class TimeEntriesModule {}
