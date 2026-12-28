import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { SystemSettingsController } from './system-settings.controller';
import { RouteThemeController } from './route-theme.controller';
import { EscalatorScheduleController } from './escalator-schedule.controller';
import { SystemSettingsService } from './system-settings.service';

@Module({
  imports: [DatabaseModule],
  controllers: [SystemSettingsController, RouteThemeController, EscalatorScheduleController],
  providers: [SystemSettingsService],
  exports: [SystemSettingsService],
})
export class SystemSettingsModule {}
