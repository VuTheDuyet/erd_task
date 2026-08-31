import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';

// Deliberately does not allow editing startedAt/endedAt after the fact —
// keeps a stopped entry's recorded duration trustworthy. Only metadata is
// editable.
export class UpdateTimeEntryDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsBoolean()
  isBillable?: boolean;
}
