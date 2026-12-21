import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MinLength } from 'class-validator';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class BuildEvacuationQueryDto {
  @ApiProperty({
    description: 'Route node id where the visitor currently is.',
    example: 'cmrdinirk0001w3awtdjmkjyg',
  })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  fromNodeId!: string;

  @ApiPropertyOptional({
    description: 'Optional floor id. If provided, route is built only on this floor.',
  })
  @Transform(trimString)
  @IsOptional()
  @IsString()
  floorId?: string;
}
