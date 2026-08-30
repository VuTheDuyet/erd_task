import { PartialType, OmitType } from '@nestjs/mapped-types';
import { CreateDepartmentDto } from './create-department.dto';

// companyId is set once at creation and never changes on update.
export class UpdateDepartmentDto extends PartialType(
  OmitType(CreateDepartmentDto, ['companyId'] as const),
) {}
