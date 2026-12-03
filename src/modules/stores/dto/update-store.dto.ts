import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { CreateStoreDto } from './create-store.dto';

export class UpdateStoreDto extends PartialType(CreateStoreDto) {
  @ApiPropertyOptional({
    description: 'When true, clears the store logo (sets logoAssetId to null).',
  })
  @IsOptional()
  @IsBoolean()
  clearLogoAsset?: boolean;
}