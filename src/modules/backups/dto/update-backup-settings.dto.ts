import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';
import { toOptionalBoolean } from '../../../common/transformers/query.transformers';

export class UpdateBackupSettingsDto {
  @ApiPropertyOptional({ description: 'Enable or disable automatically scheduled backups.' })
  @Transform(toOptionalBoolean)
  @IsOptional()
  @IsBoolean()
  autoEnabled?: boolean;

  @ApiPropertyOptional({ example: '03:00', description: 'Daily local start time in HH:mm format.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'scheduleTime must be in HH:mm format' })
  scheduleTime?: string;

  @ApiPropertyOptional({
    minimum: 1,
    maximum: 3650,
    description: 'How many days to keep stored backups.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3650)
  retentionDays?: number;

  @ApiPropertyOptional({ example: 'Europe/Moscow', description: 'IANA timezone for scheduleTime.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  timezone?: string;
}

export class RunBackupDto {
  @ApiPropertyOptional({ enum: ['database', 'full'], default: 'full' })
  @IsOptional()
  @IsIn(['database', 'full'])
  kind?: 'database' | 'full';
}
