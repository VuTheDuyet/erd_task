import { forwardRef, Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { CalendarModule } from '../calendar/calendar.module';
import { RequestsController } from './requests.controller';
import { RequestsService } from './requests.service';

@Module({
  // forwardRef: CalendarModule also imports RequestsModule (a
  // request-linked calendar event needs RequestsService's visibility
  // check) — see calendar.module.ts.
  imports: [NotificationsModule, forwardRef(() => CalendarModule)],
  controllers: [RequestsController],
  providers: [RequestsService],
  exports: [RequestsService],
})
export class RequestsModule {}
