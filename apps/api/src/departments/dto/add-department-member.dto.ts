import { IsBoolean, IsOptional, IsUUID } from 'class-validator';

export class AddDepartmentMemberDto {
  @IsUUID()
  userId!: string;

  @IsOptional()
  @IsBoolean()
  canReceive?: boolean;
}
