import { IsEmail, IsEnum, IsOptional, IsString, IsUUID, MinLength } from 'class-validator';
import { UserRole } from '@erd-task/shared';

export class CreateUserDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8)
  password!: string;

  @IsString()
  @MinLength(1)
  fullName!: string;

  @IsEnum(UserRole)
  role!: UserRole;

  // Only honored for a SUPER_ADMIN caller — see resolveActingCompanyId.
  // Required when role is SUPER_ADMIN itself is rejected in the service
  // (a SUPER_ADMIN user never belongs to a company).
  @IsOptional()
  @IsUUID()
  companyId?: string;
}
