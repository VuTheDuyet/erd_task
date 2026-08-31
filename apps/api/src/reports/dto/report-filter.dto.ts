import { IsBooleanString, IsISO8601, IsOptional, IsUUID } from 'class-validator';

export class ReportFilterDto {
  @IsOptional()
  @IsISO8601()
  from?: string;

  @IsOptional()
  @IsISO8601()
  to?: string;

  // SUPER_ADMIN/COMPANY_ADMIN only — ignored (forced to the caller) for
  // everyone else.
  @IsOptional()
  @IsUUID()
  userId?: string;

  @IsOptional()
  @IsUUID()
  requestId?: string;

  @IsOptional()
  @IsUUID()
  departmentId?: string;

  // Only meaningful for SUPER_ADMIN — see ListDepartmentsQueryDto.
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @IsOptional()
  @IsBooleanString()
  csv?: string;
}
