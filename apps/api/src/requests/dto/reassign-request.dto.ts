import { IsOptional, IsString, IsUUID } from 'class-validator';

export class ReassignRequestDto {
  @IsUUID()
  userId!: string;

  @IsOptional()
  @IsString()
  note?: string;
}
