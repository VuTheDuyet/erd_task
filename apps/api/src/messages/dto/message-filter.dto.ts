import { IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export class MessageFilterDto extends PaginationQueryDto {
  // Narrows the list to replies on one specific message.
  @IsOptional()
  @IsUUID()
  parentId?: string;
}
