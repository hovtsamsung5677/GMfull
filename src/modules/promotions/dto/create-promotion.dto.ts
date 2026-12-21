import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  Matches,
} from 'class-validator';
import { IsIdentifier } from '../../../common/decorators/identifier.decorator';
import { Clearable } from '../../../common/decorators/nullable.decorator';
import { toOptionalBoolean } from '../../../common/transformers/query.transformers';
import { NoHtmlTags } from '../../../common/validation/no-html-tags.decorator';

export class CreatePromotionDto {
  @ApiProperty({ example: 'Скидка 20% на спортивную одежду' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @NoHtmlTags({ message: 'Название не должно содержать HTML-теги' })
  title!: string;

  @ApiProperty({
    example: 'sportmaster-summer-sale',
    description: 'Public identifier. The backend normalizes it to a lowercase URL-safe slug.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @NoHtmlTags({ message: 'Slug не должен содержать HTML-теги' })
  slug!: string;

  @ApiPropertyOptional({ nullable: true, maxLength: 5000 })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  @Clearable()
  @NoHtmlTags({ message: 'Описание не должно содержать HTML-теги' })
  description?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    maxLength: 20000,
    description: 'Full promotion terms displayed to administrators.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20000)
  @Clearable()
  @NoHtmlTags({ message: 'Условия не должны содержать HTML-теги' })
  terms?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: '详见详情',
    maxLength: 120,
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Clearable()
  @NoHtmlTags({ message: 'Текст кнопки не должен содержать HTML-теги' })
  buttonText?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: '/stores/sportmaster',
    description:
      'Internal path or absolute CTA URL. Must be an application-relative path or an http(s) URL.',
    maxLength: 2048,
  })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  @Matches(/^(?:\/(?!\/)|https?:\/\/)/i, {
    message: 'buttonUrl must be an application-relative path or an http(s) URL',
  })
  @Clearable()
  buttonUrl?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Required for an active promotion and must match the selected store tenant. Nullable for inactive drafts.',
  })
  @IsIdentifier()
  @IsOptional()
  @Clearable()
  tenantId?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Required for an active promotion. Nullable for inactive drafts.',
  })
  @IsIdentifier()
  @IsOptional()
  @Clearable()
  storeId?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Active FileAsset id with kind IMAGE.',
  })
  @IsIdentifier()
  @IsOptional()
  @Clearable()
  imageAssetId?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    format: 'date-time',
    example: '2026-07-20T07:00:00.000Z',
  })
  @IsOptional()
  @IsDateString()
  @Clearable()
  startsAt?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    format: 'date-time',
    example: '2026-08-20T20:00:00.000Z',
  })
  @IsOptional()
  @IsDateString()
  @Clearable()
  endsAt?: string | null;

  @ApiPropertyOptional({ default: true, example: true })
  @Transform(toOptionalBoolean)
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ default: 0, minimum: 0, maximum: 1000000 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  sortOrder?: number;

  @ApiPropertyOptional({ type: Object, nullable: true })
  @IsOptional()
  @IsObject()
  @Clearable()
  metadata?: Record<string, unknown> | null;
}
