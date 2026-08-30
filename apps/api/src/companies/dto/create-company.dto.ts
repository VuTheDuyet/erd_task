import { IsInt, IsOptional, IsPositive, IsString, Matches, MinLength } from 'class-validator';

export class CreateCompanyDto {
  @IsString()
  @MinLength(2)
  name!: string;

  @IsString()
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/, {
    message: 'slug must be lowercase, alphanumeric, hyphen-separated',
  })
  slug!: string;

  // Seat limit — null/omitted means unlimited. Only SUPER_ADMIN can set it
  // (enforced by @Roles(SUPER_ADMIN) on the whole CompaniesModule).
  @IsOptional()
  @IsInt()
  @IsPositive()
  maxUsers?: number;
}
