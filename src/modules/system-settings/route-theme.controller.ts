import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { SystemSettingsService } from './system-settings.service';

const ROUTE_THEME_KEY = 'ui.route-theme';
const ROUTE_THEMES = ['classic', 'holiday'] as const;

class RouteThemeDto {
  @IsIn(ROUTE_THEMES)
  theme!: (typeof ROUTE_THEMES)[number];
}

@ApiTags('route-theme')
@Controller()
export class RouteThemeController {
  constructor(private readonly settings: SystemSettingsService) {}

  @Get('public/route-theme')
  async getTheme(): Promise<RouteThemeDto> {
    const value = await this.settings.getJson<RouteThemeDto>(ROUTE_THEME_KEY);
    return { theme: value?.theme === 'classic' ? 'classic' : 'holiday' };
  }

  @Patch('admin/route-theme')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'MALL_ADMIN')
  async updateTheme(@Body() { theme }: RouteThemeDto): Promise<RouteThemeDto> {
    await this.settings.upsert({ key: ROUTE_THEME_KEY, value: { theme }, isPublic: true });
    return { theme };
  }
}
