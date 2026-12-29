import {
  BadRequestException, Body, Controller, Delete, Get, NotFoundException,
  Param, ParseIntPipe, Patch, Post, UseGuards,
} from '@nestjs/common';
import { IsIn, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import {
  ESCALATOR_SCHEDULE_KEY,
  isEscalatorReversedOn,
  normalizeEscalatorSchedule,
  resolveEscalatorDirection,
} from '../../common/utils/escalator-schedule.util';
import { PrismaService } from '../../database/prisma.service';
import { SystemSettingsService } from '../system-settings/system-settings.service';

const infrastructureTypes = [
  'ELEVATOR',
  'STAIRS',
  'ESCALATOR',
  'TOILET',
  'TOILET_MEN',
  'TOILET_WOMEN',
  'TOILET_FAMILY',
  'TOILET_ACCESSIBLE',
  'ADMINISTRATOR',
  'SECURITY',
] as const;
const routeDirections = ['UP', 'DOWN', 'BOTH'] as const;
type RouteDirectionValue = (typeof routeDirections)[number];
const iconFields = { id: true, type: true, name: true, direction: true, x: true, y: true, storeId: true } as const;

class SaveInfrastructureIconDto {
  @IsIn(infrastructureTypes)
  type!: (typeof infrastructureTypes)[number];

  @IsOptional()
  @IsIn(routeDirections)
  direction?: RouteDirectionValue;

  @IsString()
  @Matches(/\S/)
  @MaxLength(100)
  name!: string;

  @IsNumber()
  @Min(0)
  @Max(900)
  x!: number;

  @IsNumber()
  @Min(0)
  @Max(600)
  y!: number;

  @IsOptional()
  @IsString()
  storeId?: string | null;
}

@Controller('public/floors/:floorNumber/infrastructure-icons')
export class InfrastructureIconsPublicController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SystemSettingsService,
  ) {}

  @Get()
  async list(@Param('floorNumber', ParseIntPipe) floorNumber: number) {
    const icons = await this.prisma.floorIcon.findMany({
      where: {
        floor: { number: floorNumber, isActive: true },
        isActive: true,
        type: { in: [...infrastructureTypes] },
      },
      select: iconFields,
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    });

    const stored = await this.settings.getJson<unknown>(ESCALATOR_SCHEDULE_KEY);
    const schedule = normalizeEscalatorSchedule(stored);
    const reversed = isEscalatorReversedOn(new Date(), schedule);
    if (!reversed) return icons;

    return icons.map(icon =>
      icon.type === 'ESCALATOR'
        ? { ...icon, direction: resolveEscalatorDirection(icon.direction, true) }
        : icon,
    );
  }
}

@Controller('admin/floors/:floorId/infrastructure-icons')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('SUPER_ADMIN', 'MALL_ADMIN', 'CONTENT_MANAGER')
export class InfrastructureIconsAdminController {
  constructor(private readonly prisma: PrismaService) {}

  private async iconData(floorId: string, dto: SaveInfrastructureIconDto) {
    if (dto.storeId && !(await this.prisma.store.findFirst({
      where: { id: dto.storeId, floorId },
      select: { id: true },
    }))) {
      throw new BadRequestException('Выберите карточку на этом этаже.');
    }

    return {
      type: dto.type,
      name: dto.name.trim(),
      direction: dto.direction ?? 'BOTH',
      x: dto.x,
      y: dto.y,
      storeId: dto.storeId || null,
    };
  }

  private iconScope(floorId: string, id: string) {
    return { id, floorId, isActive: true, type: { in: [...infrastructureTypes] } };
  }

  @Post()
  async create(@Param('floorId') floorId: string, @Body() dto: SaveInfrastructureIconDto) {
    const floor = await this.prisma.floor.findFirst({
      where: { id: floorId, isActive: true },
      select: { id: true },
    });
    if (!floor) throw new NotFoundException('Этаж не найден.');

    return this.prisma.floorIcon.create({
      data: { floorId, ...await this.iconData(floorId, dto) },
      select: iconFields,
    });
  }

  @Patch(':id')
  async update(@Param('floorId') floorId: string, @Param('id') id: string, @Body() dto: SaveInfrastructureIconDto) {
    const icons = await this.prisma.floorIcon.updateManyAndReturn({
      where: this.iconScope(floorId, id),
      data: await this.iconData(floorId, dto),
      select: iconFields,
    });
    if (icons.length === 0) throw new NotFoundException('Иконка не найдена.');
    return icons[0];
  }

  @Delete(':id')
  async remove(@Param('floorId') floorId: string, @Param('id') id: string) {
    const result = await this.prisma.floorIcon.updateMany({
      where: this.iconScope(floorId, id),
      data: { isActive: false },
    });
    if (result.count === 0) throw new NotFoundException('Иконка не найдена.');
    return { id };
  }
}
