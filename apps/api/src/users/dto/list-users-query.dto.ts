import { IsEnum, IsOptional, IsUUID } from 'class-validator';
import { UserRole } from '@erd-task/shared';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export class ListUsersQueryDto extends PaginationQueryDto {
  // Only meaningful for SUPER_ADMIN — see ListDepartmentsQueryDto.
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;
}
