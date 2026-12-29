import { Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import * as crypto from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';

const TOKEN_LENGTH = 16;
const DEFAULT_TTL_MINUTES = 60;

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

function randomToken(length: number): string {
  const bytes = crypto.randomBytes(length);
  let token = '';
  for (let i = 0; i < length; i += 1) {
    token += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return token;
}

@Injectable()
export class SharedRoutesService implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private readonly logger = new Logger(SharedRoutesService.name);

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    this.timer = setInterval(() => {
      void this.removeExpired().catch(error => this.logger.error('Expired route cleanup failed', error));
    }, 60_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async removeExpired() {
    return this.prisma.$executeRaw`
      DELETE FROM "SharedRoute" WHERE id IN (
        SELECT id FROM "SharedRoute" WHERE "expiresAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
        ORDER BY "expiresAt" LIMIT 1000 FOR UPDATE SKIP LOCKED
      )
    `;
  }

  async create(payload: unknown, ttlMinutes = DEFAULT_TTL_MINUTES) {
    const token = randomToken(TOKEN_LENGTH);
    const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

    const record = await this.prisma.sharedRoute.create({
      data: {
        token,
        payload: payload as object,
        expiresAt,
      },
    });

    return {
      token: record.token,
      expiresAt: record.expiresAt.toISOString(),
    };
  }

  async getByToken(token: string) {
    const record = await this.prisma.sharedRoute.findUnique({
      where: { token },
    });

    if (!record) {
      throw new NotFoundException('Shared route not found');
    }

    if (record.expiresAt.getTime() <= Date.now()) {
      throw new NotFoundException('Shared route expired');
    }

    return record.payload;
  }
}
