import { IsOptional, IsString, IsUUID, MinLength } from 'class-validator';

export class CreateDepartmentDto {
  @IsString()
  @MinLength(2)
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  // Only honored when the caller is SUPER_ADMIN (they operate across
  // tenants). For COMPANY_ADMIN this is always ignored in favor of their
  // own companyId from the JWT — never trust a client-supplied companyId
  // for a same-tenant actor.
  @IsOptional()
  @IsUUID()
  companyId?: string;
}
