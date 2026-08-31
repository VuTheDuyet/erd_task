import { IsBoolean, IsISO8601, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

// Manual entries only — start/stop timers use their own dedicated
// endpoints (POST .../time-entries/start, POST .../time-entries/:id/stop)
// since those compute startedAt/endedAt themselves rather than accepting
// them from the client.
export class CreateTimeEntryDto {
  // Who the time is being logged for — an admin logging on behalf of a
  // team member. Defaults to the caller themselves when omitted.
  @IsOptional()
  @IsUUID()
  userId?: string;

  @IsISO8601()
  startedAt!: string;

  @IsISO8601()
  endedAt!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsBoolean()
  isBillable?: boolean;
}
