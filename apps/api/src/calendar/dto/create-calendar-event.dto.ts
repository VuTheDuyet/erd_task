import { IsBoolean, IsEnum, IsISO8601, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { CalendarEventType } from '@prisma/client';

export class CreateCalendarEventDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsEnum(CalendarEventType)
  eventType!: CalendarEventType;

  @IsISO8601()
  startDate!: string;

  @IsOptional()
  @IsISO8601()
  endDate?: string;

  @IsOptional()
  @IsBoolean()
  allDay?: boolean;

  @IsOptional()
  @IsUUID()
  requestId?: string;

  // Only honored for SUPER_ADMIN/COMPANY_ADMIN — a non-admin's event is
  // always private to themselves, enforced in CalendarService regardless
  // of what's sent here.
  @IsOptional()
  @IsBoolean()
  isPublic?: boolean;

  // Only honored for SUPER_ADMIN (they have no home company) — same
  // pattern as CreateDepartmentDto.companyId. Ignored for everyone else,
  // who is always pinned to their own company.
  @IsOptional()
  @IsUUID()
  companyId?: string;
}
