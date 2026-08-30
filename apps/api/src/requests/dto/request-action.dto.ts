import { IsOptional, IsString } from 'class-validator';

// Shared body shape for the simple request_status actions: submit, cancel,
// close.
export class RequestActionDto {
  @IsOptional()
  @IsString()
  note?: string;
}
