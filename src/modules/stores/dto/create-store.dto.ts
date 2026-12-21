import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { IsIdentifier } from '../../../common/decorators/identifier.decorator';
import { Clearable } from '../../../common/decorators/nullable.decorator';
import { toOptionalBoolean } from '../../../common/transformers/query.transformers';
import { NoHtmlTags } from '../../../common/validation/no-html-tags.decorator';

export class CreateStoreDto {
  @ApiProperty({ example: 'GREEN Coffee' })
  @IsString()
  @MaxLength(160)
  @NoHtmlTags({ message: 'Название не должно содержать HTML-теги' })
  name!: string;

  @ApiPropertyOptional({ example: 'green-coffee' })
  @IsOptional()
  @IsString()
  @MaxLength(180)
  @NoHtmlTags({ message: 'Slug не должен содержать HTML-теги' })
  slug?: string;

  @ApiPropertyOptional()
  @Clearable()
  @IsIdentifier()
  @IsOptional()
  tenantId?: string | null;

  @ApiPropertyOptional()
  @Clearable()
  @IsIdentifier()
  @IsOptional()
  categoryId?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Existing floor id used to validate linked map objects and route nodes.',
  })
  @IsIdentifier()
  @Clearable()
  @IsOptional()
  floorId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @NoHtmlTags({ message: 'Описание не должно содержать HTML-теги' })
  description?: string | null;

  @ApiPropertyOptional({ example: '1-105' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @NoHtmlTags({ message: 'Номер кабинета не должен содержать HTML-теги' })
  roomNumber?: string | null;

  @ApiPropertyOptional({ example: '+79990000000' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  @NoHtmlTags({ message: 'Телефон не должен содержать HTML-теги' })
  phone?: string | null;

  @ApiPropertyOptional({ example: 'store@example.com' })
  @IsOptional()
  @IsEmail()
  email?: string | null;

  @ApiPropertyOptional({ example: 'https://example.com' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  @NoHtmlTags({ message: 'Сайт не должен содержать HTML-теги' })
  website?: string | null;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  workingHours?: Record<string, unknown> | null;

  @ApiPropertyOptional({
    example: 'coffee drinks cafe food',
    description: 'Search terms used by the public store search endpoint.',
  })
  @IsOptional()
  @IsString()
  @NoHtmlTags({ message: 'Ключевые слова не должны содержать HTML-теги' })
  searchKeywords?: string | null;

  @ApiPropertyOptional()
  @Clearable()
  @IsIdentifier()
  @IsOptional()
  logoAssetId?: string | null;

  @ApiPropertyOptional()
  @Clearable()
  @IsIdentifier()
  @IsOptional()
  coverAssetId?: string | null;

  @ApiPropertyOptional({ description: 'Equirectangular image used by the 360-degree viewer.' })
  @Clearable()
  @IsIdentifier()
  @IsOptional()
  panoramaAssetId?: string | null;

  @ApiPropertyOptional({ description: 'Optional store marker X on the 900x600 plan.' })
  @Clearable()
  @IsOptional()
  @IsNumber()
  mapX?: number | null;

  @ApiPropertyOptional({ description: 'Optional store marker Y on the 900x600 plan.' })
  @Clearable()
  @IsOptional()
  @IsNumber()
  mapY?: number | null;

  @ApiPropertyOptional({
    type: [String],
    maxItems: 200,
    description:
      'Exact MapObject id set to link to the store. On update, omit this field to preserve current links.',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  mapObjectIds?: string[];

  @ApiPropertyOptional({
    type: [String],
    maxItems: 200,
    description:
      'Existing RouteNode ids to validate as store links. Each node must reference one of the linked map objects.',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  routeNodeIds?: string[];

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Preferred existing MapObject id. It must be linked to this store. Send null to clear the preference.',
  })
  @IsIdentifier()
  @Clearable()
  @IsOptional()
  primaryMapObjectId?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Preferred existing STORE_ANCHOR RouteNode id. It must be linked through a store map object.',
  })
  @IsIdentifier()
  @Clearable()
  @IsOptional()
  primaryRouteNodeId?: string | null;

  @ApiPropertyOptional({ example: true, default: true })
  @Transform(toOptionalBoolean)
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ example: true, default: true })
  @Transform(toOptionalBoolean)
  @IsOptional()
  @IsBoolean()
  isVisible?: boolean;
}
