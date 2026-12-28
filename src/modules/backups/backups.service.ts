import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '../../generated/prisma/client';
import { spawn, type ChildProcess } from 'child_process';
import { createWriteStream, existsSync } from 'fs';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from 'fs/promises';
import { tmpdir } from 'os';
import { basename, dirname, join, resolve } from 'path';
import { PrismaService } from '../../database/prisma.service';
import {
  DEFAULT_BACKUP_TIMEZONE,
  DEFAULT_BACKUP_TIME,
  isValidScheduleTime,
  nextScheduledRun,
} from '../../common/utils/schedule-time.util';
import { AuditService } from '../audit/audit.service';
import { UpdateBackupSettingsDto } from './dto/update-backup-settings.dto';

export interface BackupFile {
  filePath: string;
  filename: string;
  size: number;
  cleanup: () => Promise<void>;
}

export interface BackupSettings {
  autoEnabled: boolean;
  scheduleTime: string;
  timezone: string;
  retentionDays: number;
}

export interface BackupRunRecord {
  at: string;
  success: boolean;
  filename: string | null;
  size: number | null;
  durationMs: number;
  trigger: 'auto' | 'manual';
  error: string | null;
}

export interface StoredBackup {
  filename: string;
  size: number;
  createdAt: string;
  kind: 'database' | 'full';
}

export interface BackupInfo {
  databaseBackupAvailable: boolean;
  pgDumpVersion: string | null;
  uploadsIncluded: boolean;
  backupDir: string;
  settings: BackupSettings;
  lastRun: BackupRunRecord | null;
  nextRunAt: string | null;
}

interface BackupStoredState {
  lastRun: BackupRunRecord | null;
  lastSuccessAt: string | null;
}

interface PgConnection {
  host: string;
  port: string;
  user: string;
  password: string;
  database: string;
  schema: string;
  sslMode: string | null;
}

const SETTINGS_KEY = 'backups.settings';
const STATE_KEY = 'backups.state';
const STORED_FILENAME_REGEX = /^greenmall_(backup|database)_[A-Za-z0-9_.-]+\.(tar\.gz|sql)$/;
const DEFAULT_RETENTION_DAYS = 30;
const MAX_TIMEOUT_MS = 2_147_483_647;

function timestampForFilename(date = new Date()): string {
  const iso = date.toISOString(); // 2026-12-28T12:34:56.789Z
  const datePart = iso.slice(0, 10).replace(/-/g, '');
  const timePart = iso.slice(11, 19).replace(/:/g, '');
  return `${datePart}_${timePart}`;
}

function isIanaTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

@Injectable()
export class BackupsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BackupsService.name);
  private scheduleTimer: NodeJS.Timeout | null = null;
  private nextRunAt: Date | null = null;
  private running = false;

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  onModuleInit(): void {
    const nodeEnv = this.configService.get<string>('NODE_ENV') ?? process.env.NODE_ENV;
    const forced = this.configService.get<string>('BACKUP_AUTO_ENABLED');
    const enabledInTests = nodeEnv === 'test' && forced === 'true';
    if (nodeEnv === 'test' && !enabledInTests) {
      return;
    }
    void this.reschedule().catch(error => {
      this.logger.warn(`Failed to initialize backup scheduler: ${String(error)}`);
    });
  }

  onModuleDestroy(): void {
    if (this.scheduleTimer) {
      clearTimeout(this.scheduleTimer);
      this.scheduleTimer = null;
    }
    this.nextRunAt = null;
  }

  async getInfo(): Promise<BackupInfo> {
    let pgDumpVersion: string | null = null;
    try {
      const result = await this.runCommand(this.pgDumpPath, ['--version']);
      pgDumpVersion = result.stdout.trim() || 'pg_dump';
    } catch {
      pgDumpVersion = null;
    }

    const settings = await this.getSettings();
    const state = await this.getState();
    const nextRunAt =
      settings.autoEnabled
        ? (this.nextRunAt ??
          nextScheduledRun(new Date(), settings.scheduleTime, settings.timezone)).toISOString()
        : null;

    return {
      databaseBackupAvailable: pgDumpVersion !== null,
      pgDumpVersion,
      uploadsIncluded: existsSync(this.uploadsDir),
      backupDir: this.backupDir,
      settings,
      lastRun: state.lastRun,
      nextRunAt,
    };
  }

  async getSettings(): Promise<BackupSettings> {
    const stored = await this.readSettingJson<Partial<BackupSettings>>(SETTINGS_KEY);
    const envAuto = (this.configService.get<string>('BACKUP_AUTO_ENABLED') ?? '').trim();
    const envTime = (this.configService.get<string>('BACKUP_TIME') ?? '').trim();
    const envTz = (
      this.configService.get<string>('BACKUP_TIMEZONE') ??
      this.configService.get<string>('MALL_TIMEZONE') ??
      ''
    ).trim();
    const envRetention = Number(this.configService.get<string>('BACKUP_RETENTION_DAYS'));

    const defaults: BackupSettings = {
      autoEnabled: envAuto ? envAuto.toLowerCase() !== 'false' : true,
      scheduleTime: isValidScheduleTime(envTime) ? envTime : DEFAULT_BACKUP_TIME,
      timezone: envTz && isIanaTimeZone(envTz) ? envTz : DEFAULT_BACKUP_TIMEZONE,
      retentionDays:
        Number.isInteger(envRetention) && envRetention >= 1 && envRetention <= 3650
          ? envRetention
          : DEFAULT_RETENTION_DAYS,
    };

    if (!stored) return defaults;

    return {
      autoEnabled: typeof stored.autoEnabled === 'boolean' ? stored.autoEnabled : defaults.autoEnabled,
      scheduleTime:
        typeof stored.scheduleTime === 'string' && isValidScheduleTime(stored.scheduleTime)
          ? stored.scheduleTime
          : defaults.scheduleTime,
      timezone:
        typeof stored.timezone === 'string' && isIanaTimeZone(stored.timezone)
          ? stored.timezone
          : defaults.timezone,
      retentionDays:
        typeof stored.retentionDays === 'number' &&
        Number.isInteger(stored.retentionDays) &&
        stored.retentionDays >= 1 &&
        stored.retentionDays <= 3650
          ? stored.retentionDays
          : defaults.retentionDays,
    };
  }

  async updateSettings(dto: UpdateBackupSettingsDto): Promise<BackupInfo> {
    const current = await this.getSettings();
    if (dto.timezone !== undefined && !isIanaTimeZone(dto.timezone)) {
      throw new BadRequestException('Unknown timezone');
    }
    const next: BackupSettings = {
      autoEnabled: dto.autoEnabled ?? current.autoEnabled,
      scheduleTime: dto.scheduleTime ?? current.scheduleTime,
      timezone: dto.timezone ?? current.timezone,
      retentionDays: dto.retentionDays ?? current.retentionDays,
    };
    await this.prisma.systemSetting.upsert({
      where: { key: SETTINGS_KEY },
      update: {
        value: next as unknown as Prisma.InputJsonValue,
        description: 'Automatic backup schedule and retention policy.',
        isPublic: false,
      },
      create: {
        key: SETTINGS_KEY,
        value: next as unknown as Prisma.InputJsonValue,
        description: 'Automatic backup schedule and retention policy.',
        isPublic: false,
      },
    });
    await this.reschedule();
    return this.getInfo();
  }

  async runBackupNow(kind: 'database' | 'full', trigger: 'auto' | 'manual'): Promise<StoredBackup> {
    if (this.running) {
      throw new ConflictException('Резервное копирование уже выполняется. Повторите попытку позже.');
    }
    this.running = true;
    const startedAt = Date.now();
    try {
      const backup = await this.createStoredBackup(kind);
      const settings = await this.getSettings();
      await this.pruneOldBackups(settings.retentionDays, backup.filename);
      await this.saveState({
        lastRun: {
          at: new Date().toISOString(),
          success: true,
          filename: backup.filename,
          size: backup.size,
          durationMs: Date.now() - startedAt,
          trigger,
          error: null,
        },
        lastSuccessAt: new Date().toISOString(),
      });
      if (trigger === 'auto') {
        await this.auditService.record({
          actorEmail: 'system',
          actorRole: 'SYSTEM',
          action: 'BACKUP_SCHEDULED',
          entityType: 'BACKUP',
          entityId: backup.filename,
          method: 'CRON',
          path: '/admin/backups/run',
          statusCode: 200,
          success: true,
          summary: `Scheduled backup ${backup.filename}`,
          metadata: { kind, filename: backup.filename, size: backup.size },
        });
      }
      this.logger.log(`Backup ${backup.filename} created (${backup.size} bytes, ${trigger})`);
      return backup;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.saveState({
        lastRun: {
          at: new Date().toISOString(),
          success: false,
          filename: null,
          size: null,
          durationMs: Date.now() - startedAt,
          trigger,
          error: message,
        },
        lastSuccessAt: (await this.getState()).lastSuccessAt,
      }).catch(() => undefined);
      if (trigger === 'auto') {
        await this.auditService
          .record({
            actorEmail: 'system',
            actorRole: 'SYSTEM',
            action: 'BACKUP_FAILED',
            entityType: 'BACKUP',
            method: 'CRON',
            path: '/admin/backups/run',
            statusCode: 500,
            success: false,
            summary: 'Scheduled backup failed',
            metadata: { kind, error: message },
          })
          .catch(() => undefined);
      }
      this.logger.error(`Backup failed (${trigger}): ${message}`);
      throw error;
    } finally {
      this.running = false;
    }
  }

  async listStoredBackups(): Promise<StoredBackup[]> {
    const dir = this.backupDir;
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return [];
    }
    const items: StoredBackup[] = [];
    for (const name of names) {
      if (!STORED_FILENAME_REGEX.test(name)) continue;
      try {
        const info = await stat(join(dir, name));
        if (!info.isFile()) continue;
        items.push({
          filename: name,
          size: info.size,
          createdAt: info.mtime.toISOString(),
          kind: name.startsWith('greenmall_database_') ? 'database' : 'full',
        });
      } catch {
        // File disappeared between readdir and stat.
      }
    }
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return items;
  }

  async resolveStoredBackup(filename: string): Promise<StoredBackup & { filePath: string }> {
    if (!STORED_FILENAME_REGEX.test(filename)) {
      throw new NotFoundException('Backup not found');
    }
    const filePath = join(this.backupDir, filename);
    try {
      const info = await stat(filePath);
      if (!info.isFile()) throw new NotFoundException('Backup not found');
      return {
        filename,
        filePath,
        size: info.size,
        createdAt: info.mtime.toISOString(),
        kind: filename.startsWith('greenmall_database_') ? 'database' : 'full',
      };
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw new NotFoundException('Backup not found');
    }
  }

  async deleteStoredBackup(filename: string): Promise<{ success: boolean }> {
    const backup = await this.resolveStoredBackup(filename);
    await unlink(backup.filePath);
    return { success: true };
  }

  async createDatabaseBackup(): Promise<BackupFile> {
    const workDir = await mkdtemp(join(tmpdir(), 'gm-db-backup-'));
    const filename = `greenmall_database_${timestampForFilename()}.sql`;
    const filePath = join(workDir, filename);

    try {
      await this.dumpDatabase(filePath);
      const fileStats = await stat(filePath);
      return {
        filePath,
        filename,
        size: fileStats.size,
        cleanup: () => rm(workDir, { recursive: true, force: true }),
      };
    } catch (error) {
      await rm(workDir, { recursive: true, force: true });
      throw error;
    }
  }

  async createFullBackup(): Promise<BackupFile> {
    const workDir = await mkdtemp(join(tmpdir(), 'gm-full-backup-'));
    const archiveDir = await mkdtemp(join(tmpdir(), 'gm-full-archive-'));
    const filename = `greenmall_backup_${timestampForFilename()}.tar.gz`;
    const archivePath = join(archiveDir, filename);
    const dumpPath = join(workDir, 'database.sql');
    const manifestPath = join(workDir, 'manifest.json');
    const cleanup = async () => {
      await Promise.all([
        rm(workDir, { recursive: true, force: true }),
        rm(archiveDir, { recursive: true, force: true }),
      ]);
    };

    try {
      const connection = this.getPgConnection();
      await this.dumpDatabase(dumpPath);

      const uploadsDir = this.uploadsDir;
      const includeUploads = existsSync(uploadsDir);
      const manifest = {
        formatVersion: 1,
        createdAt: new Date().toISOString(),
        database: connection.database,
        schema: connection.schema,
        contents: ['database.sql', ...(includeUploads ? ['uploads/'] : [])],
      };
      await writeFile(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

      const tarArgs = [
        '-czf',
        archivePath,
        '-C',
        workDir,
        'database.sql',
        'manifest.json',
        ...(includeUploads ? ['-C', dirname(uploadsDir), basename(uploadsDir)] : []),
      ];
      try {
        await this.runCommand(this.tarPath, tarArgs);
      } catch (error) {
        throw this.toToolError(error, 'tar');
      }

      const fileStats = await stat(archivePath);
      return {
        filePath: archivePath,
        filename,
        size: fileStats.size,
        cleanup,
      };
    } catch (error) {
      await cleanup();
      throw error;
    }
  }

  private async createStoredBackup(kind: 'database' | 'full'): Promise<StoredBackup> {
    const temp = kind === 'database' ? await this.createDatabaseBackup() : await this.createFullBackup();
    const dir = this.backupDir;
    await mkdir(dir, { recursive: true });
    let filename = temp.filename;
    if (existsSync(join(dir, filename))) {
      const dot = filename.lastIndexOf('.');
      const suffix = `_${Date.now() % 100000}`;
      filename =
        dot > 0 ? `${filename.slice(0, dot)}${suffix}${filename.slice(dot)}` : `${filename}${suffix}`;
    }
    const destination = join(dir, filename);
    const partial = `${destination}.tmp`;
    try {
      await copyFile(temp.filePath, partial);
      await rename(partial, destination);
      const info = await stat(destination);
      return {
        filename,
        size: info.size,
        createdAt: info.mtime.toISOString(),
        kind,
      };
    } catch (error) {
      await rm(partial, { force: true }).catch(() => undefined);
      await rm(destination, { force: true }).catch(() => undefined);
      throw error;
    } finally {
      await temp.cleanup().catch(() => undefined);
    }
  }

  private async pruneOldBackups(retentionDays: number, keepFilename: string): Promise<void> {
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    const items = await this.listStoredBackups();
    for (const item of items) {
      if (item.filename === keepFilename) continue;
      if (new Date(item.createdAt).getTime() >= cutoff) continue;
      await unlink(join(this.backupDir, item.filename)).catch(error => {
        this.logger.warn(`Failed to delete old backup ${item.filename}: ${String(error)}`);
      });
    }
  }

  private async reschedule(): Promise<void> {
    if (this.scheduleTimer) {
      clearTimeout(this.scheduleTimer);
      this.scheduleTimer = null;
    }
    const settings = await this.getSettings();
    if (!settings.autoEnabled) {
      this.nextRunAt = null;
      return;
    }
    const next = nextScheduledRun(new Date(), settings.scheduleTime, settings.timezone);
    this.nextRunAt = next;
    const delay = Math.min(Math.max(next.getTime() - Date.now(), 1000), MAX_TIMEOUT_MS);
    this.scheduleTimer = setTimeout(() => {
      void this.handleScheduledRun();
    }, delay);
    this.scheduleTimer.unref?.();
  }

  private async handleScheduledRun(): Promise<void> {
    this.scheduleTimer = null;
    try {
      await this.runBackupNow('full', 'auto');
    } catch {
      // Error already recorded in state, audit log and logger.
    } finally {
      try {
        await this.reschedule();
      } catch (error) {
        this.logger.warn(`Failed to reschedule backups: ${String(error)}`);
      }
    }
  }

  private async readSettingJson<T>(key: string): Promise<T | null> {
    try {
      const record = await this.prisma.systemSetting.findUnique({
        where: { key },
        select: { value: true },
      });
      return record ? ((record.value as T) ?? null) : null;
    } catch (error) {
      this.logger.warn(`Failed to read ${key}: ${String(error)}`);
      return null;
    }
  }

  private async getState(): Promise<BackupStoredState> {
    const stored = await this.readSettingJson<Partial<BackupStoredState>>(STATE_KEY);
    return {
      lastRun: stored?.lastRun ?? null,
      lastSuccessAt: stored?.lastSuccessAt ?? null,
    };
  }

  private async saveState(state: BackupStoredState): Promise<void> {
    try {
      await this.prisma.systemSetting.upsert({
        where: { key: STATE_KEY },
        update: {
          value: state as unknown as Prisma.InputJsonValue,
          description: 'Last automatic/manual backup run state.',
          isPublic: false,
        },
        create: {
          key: STATE_KEY,
          value: state as unknown as Prisma.InputJsonValue,
          description: 'Last automatic/manual backup run state.',
          isPublic: false,
        },
      });
    } catch (error) {
      this.logger.warn(`Failed to persist backup state: ${String(error)}`);
    }
  }

  private get backupDir(): string {
    const base = (this.configService.get<string>('BACKUP_DIR') ?? 'backups').trim() || 'backups';
    return resolve(process.cwd(), base);
  }

  private get pgDumpPath(): string {
    return this.configService.get<string>('PG_DUMP_PATH')?.trim() || 'pg_dump';
  }

  private get tarPath(): string {
    return this.configService.get<string>('TAR_PATH')?.trim() || 'tar';
  }

  private get uploadsDir(): string {
    const base = this.configService.get<string>('UPLOADS_DIR')?.trim();
    return base ? join(process.cwd(), base) : join(process.cwd(), 'public', 'uploads');
  }

  private getPgConnection(): PgConnection {
    const raw =
      this.configService.get<string>('DATABASE_URL') ||
      process.env.DATABASE_URL ||
      '';
    if (!raw) {
      throw new ServiceUnavailableException('Не настроено подключение к базе данных.');
    }

    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new ServiceUnavailableException('Некорректная строка подключения к базе данных.');
    }

    const database = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
    if (!database) {
      throw new ServiceUnavailableException('В строке подключения не указана база данных.');
    }

    return {
      host: url.hostname || 'localhost',
      port: url.port || '5432',
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database,
      schema: url.searchParams.get('schema') || 'public',
      sslMode: url.searchParams.get('sslmode'),
    };
  }

  private async dumpDatabase(filePath: string): Promise<void> {
    const connection = this.getPgConnection();
    const args = [
      '--format=plain',
      '--no-owner',
      '--no-privileges',
      '--host',
      connection.host,
      '--port',
      connection.port,
      '--username',
      connection.user,
      '--dbname',
      connection.database,
    ];
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PGPASSWORD: connection.password,
      ...(connection.sslMode ? { PGSSLMODE: connection.sslMode } : {}),
    };

    await new Promise<void>((resolvePromise, reject) => {
      const output = createWriteStream(filePath);
      let child: ChildProcess;
      try {
        child = spawn(this.pgDumpPath, args, {
          env,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } catch (error) {
        output.destroy();
        reject(this.toToolError(error, 'pg_dump'));
        return;
      }

      let stderr = '';
      let settled = false;
      let childClosed = false;
      let outputFinished = false;
      let exitCode: number | null = null;

      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        child.kill();
        output.destroy();
        reject(error);
      };

      const maybeResolve = () => {
        if (settled || !childClosed || !outputFinished) return;
        if (exitCode === 0) {
          settled = true;
          resolvePromise();
          return;
        }
        this.logger.error(`pg_dump exited with code ${exitCode}: ${stderr.trim()}`);
        fail(
          new ServiceUnavailableException(
            'Не удалось создать резервную копию БД. Проверьте доступность базы данных.',
          ),
        );
      };

      child.stderr?.on('data', chunk => {
        if (stderr.length < 4000) stderr += String(chunk);
      });
      child.stdout?.pipe(output);

      child.on('error', error => fail(this.toToolError(error, 'pg_dump')));
      output.on('error', error => fail(error));
      child.on('close', code => {
        exitCode = code;
        childClosed = true;
        maybeResolve();
      });
      output.on('finish', () => {
        outputFinished = true;
        maybeResolve();
      });
    });
  }

  private runCommand(
    command: string,
    args: string[],
  ): Promise<{ stdout: string; stderr: string }> {
    return new Promise((resolvePromise, reject) => {
      let child: ChildProcess;
      try {
        child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (error) {
        reject(error);
        return;
      }

      let stdout = '';
      let stderr = '';
      child.stdout?.on('data', chunk => {
        if (stdout.length < 8000) stdout += String(chunk);
      });
      child.stderr?.on('data', chunk => {
        if (stderr.length < 8000) stderr += String(chunk);
      });
      child.on('error', error => reject(error));
      child.on('close', code => {
        if (code === 0) {
          resolvePromise({ stdout, stderr });
        } else {
          reject(new Error(stderr.trim() || `${command} exited with code ${code}`));
        }
      });
    });
  }

  private toToolError(error: unknown, tool: string): Error {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      return new ServiceUnavailableException(
        `На сервере не найдена утилита ${tool}. Установите postgresql-client и повторите попытку.`,
      );
    }
    if (error instanceof ServiceUnavailableException) {
      return error;
    }
    const message = error instanceof Error ? error.message : String(error);
    this.logger.error(`Backup tool ${tool} failed: ${message}`);
    return new ServiceUnavailableException(
      `Не удалось выполнить резервное копирование (${tool}).`,
    );
  }
}
