import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { SystemSettingsModule } from '../system-settings/system-settings.module';
import { FloorsAdminController } from './floors-admin.controller';
import { FloorsPublicController } from './floors-public.controller';
import {
  InfrastructureIconsAdminController,
  InfrastructureIconsPublicController,
} from './infrastructure-icons.controller';
import { FloorsService } from './floors.service';

@Module({
  imports: [DatabaseModule, SystemSettingsModule],
  controllers: [
    FloorsPublicController,
    FloorsAdminController,
    InfrastructureIconsPublicController,
    InfrastructureIconsAdminController,
  ],
  providers: [FloorsService],
})
export class FloorsModule {}
