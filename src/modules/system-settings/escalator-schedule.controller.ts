import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayUnique, IsArray, IsInt, Max, Min } from 'class-validator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import {
  ESCALATOR_SCHEDULE_KEY,
  getIsoWeekday,
  getMallTimezone,
  isEscalatorReversedOn,
  normalizeEscalatorSchedule,
  type EscalatorSchedule,
} from '../../common/utils/escalator-schedule.util';
import { SystemSettingsService } from './system-settings.service';

class UpdateEscalatorScheduleDto {
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  reverseDays!: number[];
}

export interface EscalatorScheduleResponseDto {
  reverseDays: number[];
  timezone: string;
  todayWeekday: number;
  reversedToday: boolean;
}

@ApiTags('escalator-schedule')
@Controller('admin/escalator-schedule')
export class EscalatorScheduleController {
  constructor(private readonly settings: SystemSettingsService) {}

  @Get()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'MALL_ADMIN', 'CONTENT_MANAGER', 'ADS_MANAGER', 'ANALYTICS_VIEWER')
  async getSchedule(): Promise<EscalatorScheduleResponseDto> {
    const stored = await this.settings.getJson<unknown>(ESCALATOR_SCHEDULE_KEY);
    return this.toResponse(normalizeEscalatorSchedule(stored));
  }

  @Patch()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'MALL_ADMIN')
  async updateSchedule(
    @Body() dto: UpdateEscalatorScheduleDto,
  ): Promise<EscalatorScheduleResponseDto> {
    const schedule = normalizeEscalatorSchedule({ reverseDays: dto.reverseDays });
    await this.settings.upsert({
      key: ESCALATOR_SCHEDULE_KEY,
      value: { reverseDays: schedule.reverseDays },
      description:
        'Дни недели (1=Пн … 7=Вс), когда направление эскалаторов меняется на противоположное.',
      isPublic: false,
    });
    return this.toResponse(schedule);
  }

  private toResponse(schedule: EscalatorSchedule): EscalatorScheduleResponseDto {
    const now = new Date();
    const timezone = getMallTimezone();
    const todayWeekday = getIsoWeekday(now, timezone);
    return {
      reverseDays: schedule.reverseDays,
      timezone,
      todayWeekday,
      reversedToday: isEscalatorReversedOn(now, schedule, timezone),
    };
  }
}
