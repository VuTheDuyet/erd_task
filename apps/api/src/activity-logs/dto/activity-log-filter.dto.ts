import { IsOptional, IsString, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export class ActivityLogFilterDto extends PaginationQueryDto {
  // SUPER_ADMIN/COMPANY_ADMIN only — narrows the company-wide view to one
  // actor. Ignored (forced to the caller's own id) for everyone else, see
  // ActivityLogsService.findAll.
  @IsOptional()
  @IsUUID()
  actorId?: string;

  @IsOptional()
  @IsString()
  entityType?: string;
}
