import { IsEnum, IsISO8601, IsOptional, IsUUID } from 'class-validator';
import { CalendarEventType } from '@prisma/client';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export class CalendarFilterDto extends PaginationQueryDto {
  // Both required in practice (validated in the service against
  // CALENDAR_EVENT_MAX_DAYS) so a "month view" query is always bounded —
  // kept optional at the DTO level since a sensible default (current
  // month) is applied when omitted.
  @IsOptional()
  @IsISO8601()
  from?: string;

  @IsOptional()
  @IsISO8601()
  to?: string;

  @IsOptional()
  @IsEnum(CalendarEventType)
  eventType?: CalendarEventType;

  // Only meaningful for SUPER_ADMIN — see ListDepartmentsQueryDto.
  @IsOptional()
  @IsUUID()
  companyId?: string;
}
