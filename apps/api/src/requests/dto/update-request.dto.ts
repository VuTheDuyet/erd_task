import { PartialType } from '@nestjs/mapped-types';
import { CreateRequestDto } from './create-request.dto';

// Only ever applied while requestStatus is still DRAFT — enforced in
// RequestsService, not here.
export class UpdateRequestDto extends PartialType(CreateRequestDto) {}
