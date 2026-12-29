import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export type PanelResolutionSource = 'PANEL' | 'ROUTE_NODE' | 'NAVIGATION_PANEL';

export class PanelPublicResponseDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Registered Panel identifier used for analytics attribution. Null when the response resolved from a fallback route node or navigation panel object.',
  })
  id!: string | null;

  @ApiProperty({ description: 'Stable panel code.' })
  code!: string;

  @ApiProperty({ description: 'Panel display name.' })
  name!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Identifier of the Floor the panel is installed on.',
  })
  floorId!: string | null;

  @ApiProperty({
    enum: ['PANEL', 'ROUTE_NODE', 'NAVIGATION_PANEL'],
    description:
      'Lookup level that produced the response: registered Panel, PANEL route node (стойка), or navigation panel map object.',
  })
  source!: PanelResolutionSource;
}
