import { Injectable, Logger, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'crypto';
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { composeUniqueFileName, normalizeExtension, sanitizeFileNameBase } from './file-name.util';
import {
  FileStorageProvider,
  FileStorageProviderInstance,
  StoreFileInput,
  StoredFile,
} from './file-storage.interface';

@Injectable()
export class LocalFileStorageProvider implements FileStorageProviderInstance {
  private readonly logger = new Logger(LocalFileStorageProvider.name);
  private readonly uploadsDir: string;

  constructor(private readonly configService: ConfigService) {
    const base = this.configService.get<string>('UPLOADS_DIR');
    this.uploadsDir = base ? join(process.cwd(), base) : join(process.cwd(), 'public', 'uploads');
    if (!existsSync(this.uploadsDir)) {
      mkdirSync(this.uploadsDir, { recursive: true });
    }
  }

  async store(input: StoreFileInput): Promise<StoredFile> {
    const extension = normalizeExtension(input.extension, input.originalName);
    const base = sanitizeFileNameBase(input.originalName);
    let filename = '';
    let fullPath = '';

    for (let attempt = 0; attempt <= 1000; attempt += 1) {
      const token = `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
      filename = composeUniqueFileName(base, extension, token);
      fullPath = join(this.uploadsDir, filename);
      try {
        writeFileSync(fullPath, input.buffer, { flag: 'wx' });
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        if (attempt === 1000) {
          throw new InternalServerErrorException('Could not allocate a unique file name');
        }
      }
    }

    const configuredPrefix = this.configService.get<string>('UPLOADS_PATH_PREFIX');
    const urlPrefix = configuredPrefix ?? '/uploads';

    return {
      filename,
      url: `${urlPrefix}/${encodeURIComponent(filename)}`,
      path: filename,
      size: input.size,
      mimeType: input.mimeType,
      provider: FileStorageProvider.LOCAL,
    };
  }

  async delete(stored: StoredFile): Promise<void> {
    try {
      const fullPath = join(this.uploadsDir, stored.filename);
      if (existsSync(fullPath)) {
        // Filesystem deletion is best-effort for an MVP local provider.
        const { unlinkSync } = await import('fs');
        unlinkSync(fullPath);
      }
    } catch (error) {
      this.logger.warn(
        `Failed to delete local file ${stored.filename}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
