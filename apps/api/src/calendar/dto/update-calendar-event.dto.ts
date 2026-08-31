import { PartialType, OmitType } from '@nestjs/mapped-types';
import { CreateCalendarEventDto } from './create-calendar-event.dto';

// requestId/companyId are set once at creation and never change on update.
export class UpdateCalendarEventDto extends PartialType(
  OmitType(CreateCalendarEventDto, ['requestId', 'companyId'] as const),
) {}
