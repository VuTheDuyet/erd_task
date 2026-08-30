import { IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export class ListDepartmentsQueryDto extends PaginationQueryDto {
  // Only meaningful for SUPER_ADMIN — COMPANY_ADMIN is always scoped to
  // their own company by the Prisma tenant middleware regardless of this.
  @IsOptional()
  @IsUUID()
  companyId?: string;
}
