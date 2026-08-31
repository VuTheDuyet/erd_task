import { forwardRef, Module } from '@nestjs/common';
import { RequestsModule } from '../requests/requests.module';
import { CalendarController } from './calendar.controller';
import { CalendarService } from './calendar.service';

@Module({
  // forwardRef: RequestsModule also imports CalendarModule (deadline
  // sync) — see requests.module.ts.
  imports: [forwardRef(() => RequestsModule)],
  controllers: [CalendarController],
  providers: [CalendarService],
  exports: [CalendarService],
})
export class CalendarModule {}
