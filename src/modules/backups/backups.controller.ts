import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { createReadStream } from 'fs';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { BackupsService, type BackupFile, type BackupInfo, type StoredBackup } from './backups.service';
import { RunBackupDto, UpdateBackupSettingsDto } from './dto/update-backup-settings.dto';

@ApiTags('admin/backups')
@ApiBearerAuth()
@Controller('admin/backups')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('SUPER_ADMIN')
export class BackupsController {
  constructor(private readonly backupsService: BackupsService) {}

  @Get('info')
  @ApiOkResponse({ description: 'Availability of backup tooling, schedule and last run state.' })
  getInfo(): Promise<BackupInfo> {
    return this.backupsService.getInfo();
  }

  @Patch('settings')
  @ApiOkResponse({ description: 'Updated automatic backup schedule.' })
  updateSettings(@Body() dto: UpdateBackupSettingsDto): Promise<BackupInfo> {
    return this.backupsService.updateSettings(dto);
  }

  @Post('run')
  @ApiOkResponse({ description: 'Create a stored backup immediately.' })
  runNow(@Body() dto: RunBackupDto): Promise<StoredBackup> {
    return this.backupsService.runBackupNow(dto.kind ?? 'full', 'manual');
  }

  @Get('stored')
  @ApiOkResponse({ description: 'List backups stored on the server.' })
  listStored(): Promise<StoredBackup[]> {
    return this.backupsService.listStoredBackups();
  }

  @Get('stored/:filename')
  @ApiOkResponse({ description: 'Download a previously stored backup.' })
  async downloadStored(
    @Param('filename') filename: string,
    @Res() res: Response,
  ): Promise<void> {
    const backup = await this.backupsService.resolveStoredBackup(filename);
    this.streamFile(
      res,
      {
        filePath: backup.filePath,
        filename: backup.filename,
        size: backup.size,
        cleanup: async () => undefined,
      },
      backup.kind === 'database' ? 'application/sql; charset=utf-8' : 'application/gzip',
    );
  }

  @Delete('stored/:filename')
  @ApiOkResponse({ description: 'Delete a stored backup.' })
  deleteStored(@Param('filename') filename: string): Promise<{ success: boolean }> {
    return this.backupsService.deleteStoredBackup(filename);
  }

  @Get('database')
  @ApiOkResponse({ description: 'Download a SQL dump of the database.' })
  async downloadDatabase(@Res() res: Response): Promise<void> {
    const backup = await this.backupsService.createDatabaseBackup();
    this.streamFile(res, backup, 'application/sql; charset=utf-8');
  }

  @Get('full')
  @ApiOkResponse({
    description: 'Download a tar.gz archive with the SQL dump, uploads and manifest.',
  })
  async downloadFull(@Res() res: Response): Promise<void> {
    const backup = await this.backupsService.createFullBackup();
    this.streamFile(res, backup, 'application/gzip');
  }

  private streamFile(res: Response, backup: BackupFile, contentType: string): void {
    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      void backup.cleanup().catch(() => undefined);
    };

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${backup.filename}"`);
    res.setHeader('Content-Length', String(backup.size));
    res.setHeader('Cache-Control', 'no-store');

    const stream = createReadStream(backup.filePath);
    stream.on('error', error => {
      cleanup();
      if (!res.headersSent) {
        res.status(500).end();
      } else {
        res.destroy(error);
      }
    });
    res.on('finish', cleanup);
    res.on('close', cleanup);
    stream.pipe(res);
  }
}
