import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'node:crypto';
import { AppConfiguration } from '../../config/configuration';
import { PrismaService } from '../../database/prisma.service';

const DEFAULT_REFRESH_TTL_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface RefreshTokenRecord {
  id: string;
  token: string;
  userId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  userAgent: string | null;
  ip: string | null;
  createdAt: Date;
  updatedAt: Date;
}

function generateToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

/** Only a digest is persisted, so a database leak does not reveal active tokens. */
function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function parseDurationMs(value: string | undefined, fallbackMs: number): number {
  const raw = (value ?? '').trim();
  if (!raw) return fallbackMs;

  if (/^\d+$/.test(raw)) {
    return Number(raw) * 1000;
  }

  const match = /^(\d+)\s*([smhd])$/i.exec(raw);
  if (!match) return fallbackMs;

  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const factor =
    unit === 's' ? 1000 : unit === 'm' ? 60_000 : unit === 'h' ? 3_600_000 : DAY_MS;
  return amount * factor;
}

@Injectable()
export class RefreshTokensService {
  private readonly ttlMs: number;

  constructor(
    private readonly prisma: PrismaService,
    configService: ConfigService,
  ) {
    const config = configService.get<AppConfiguration>('app');
    this.ttlMs = parseDurationMs(
      config?.jwt.refreshExpiresIn,
      DEFAULT_REFRESH_TTL_DAYS * DAY_MS,
    );
  }

  async create(
    userId: string,
    meta: { userAgent?: string | null; ip?: string | null },
  ): Promise<RefreshTokenRecord> {
    const token = generateToken();
    const expiresAt = new Date(Date.now() + this.ttlMs);

    const record = await this.prisma.refreshToken.create({
      data: {
        token: hashToken(token),
        userId,
        expiresAt,
        userAgent: meta.userAgent ?? null,
        ip: meta.ip ?? null,
      },
    });

    return { ...this.toRecord(record), token };
  }

  async validate(token: string): Promise<RefreshTokenRecord> {
    const record = await this.prisma.refreshToken.findUnique({
      where: { token: hashToken(token) },
    });

    if (!record) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    if (record.revokedAt) {
      throw new UnauthorizedException('Refresh token was revoked');
    }

    if (record.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException('Refresh token expired');
    }

    return this.toRecord(record);
  }

  /**
   * Rotates a refresh token atomically: the conditional update guarantees that
   * only one concurrent request can consume the old token. Other callers see
   * 401 and no extra token is issued.
   */
  async rotate(
    oldToken: string,
    meta: { userAgent?: string | null; ip?: string | null },
  ): Promise<RefreshTokenRecord> {
    const record = await this.validate(oldToken);
    const token = generateToken();
    const expiresAt = new Date(Date.now() + this.ttlMs);

    const newRecord = await this.prisma.$transaction(async tx => {
      const revoked = await tx.refreshToken.updateMany({
        where: { id: record.id, revokedAt: null, expiresAt: { gt: new Date() } },
        data: { revokedAt: new Date() },
      });

      if (revoked.count !== 1) {
        throw new UnauthorizedException('Refresh token was already used or revoked');
      }

      return tx.refreshToken.create({
        data: {
          token: hashToken(token),
          userId: record.userId,
          expiresAt,
          userAgent: meta.userAgent ?? null,
          ip: meta.ip ?? null,
        },
      });
    });

    return { ...this.toRecord(newRecord), token };
  }

  async revoke(token: string): Promise<void> {
    const record = await this.prisma.refreshToken.findUnique({
      where: { token: hashToken(token) },
    });

    if (!record || record.revokedAt) {
      return;
    }

    await this.prisma.refreshToken.update({
      where: { id: record.id },
      data: { revokedAt: new Date() },
    });
  }

  async revokeAllForUser(userId: string): Promise<number> {
    const result = await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    return result.count;
  }

  private toRecord(record: {
    id: string;
    token: string;
    userId: string;
    expiresAt: Date;
    revokedAt: Date | null;
    userAgent: string | null;
    ip: string | null;
    createdAt: Date;
    updatedAt: Date;
  }): RefreshTokenRecord {
    return {
      id: record.id,
      token: record.token,
      userId: record.userId,
      expiresAt: record.expiresAt,
      revokedAt: record.revokedAt,
      userAgent: record.userAgent,
      ip: record.ip,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }
}
