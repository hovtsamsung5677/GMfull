import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { SystemSettingsController } from './system-settings.controller';
import { RouteThemeController } from './route-theme.controller';
import { SystemSettingsService } from './system-settings.service';

@Module({
  imports: [DatabaseModule],
  controllers: [SystemSettingsController, RouteThemeController],
  providers: [SystemSettingsService],
  exports: [SystemSettingsService],
})
export class SystemSettingsModule {}
