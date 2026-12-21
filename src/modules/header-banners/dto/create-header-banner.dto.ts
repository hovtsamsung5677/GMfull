import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { NoHtmlTags } from '../../../common/validation/no-html-tags.decorator';

const SAFE_LINK_URL = /^(?:\/(?!\/)|https?:\/\/)/i;

export class CreateHeaderBannerDto {
  @ApiProperty({ example: 'Гранд-открытие', minLength: 1, maxLength: 200 })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @NoHtmlTags({ message: 'Заголовок не должен содержать HTML-теги' })
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @NoHtmlTags({ message: 'Подзаголовок не должен содержать HTML-теги' })
  subtitle?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 2048 })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  @Matches(SAFE_LINK_URL, {
    message: 'Ссылка должна начинаться с «/» или с «http://» / «https://»',
  })
  @NoHtmlTags({ message: 'Ссылка не должна содержать HTML-теги' })
  linkUrl?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  assetId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  targetStoreId?: string | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ default: 0, minimum: 0, maximum: 1000000 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  sortOrder?: number;
}
