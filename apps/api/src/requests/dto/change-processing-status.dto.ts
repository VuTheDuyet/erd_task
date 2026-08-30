import { IsEnum, IsOptional, IsString } from 'class-validator';
import { ProcessingStatus } from '@prisma/client';

export class ChangeProcessingStatusDto {
  @IsEnum(ProcessingStatus)
  status!: ProcessingStatus;

  @IsOptional()
  @IsString()
  note?: string;
}
