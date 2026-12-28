import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AuditLogQueryDto } from './dto/audit-log-query.dto';

export interface CreateAuditLogInput {
  actorId?: string | null;
  actorEmail?: string | null;
  actorRole?: string | null;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  method: string;
  path: string;
  statusCode?: number | null;
  success: boolean;
  ip?: string | null;
  userAgent?: string | null;
  summary?: string | null;
  metadata?: unknown;
}

export interface AuditLogResponse {
  id: string;
  createdAt: Date;
  actorId: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  method: string;
  path: string;
  statusCode: number | null;
  success: boolean;
  ip: string | null;
  userAgent: string | null;
  summary: string | null;
  metadata: unknown;
}

export interface AuditLogListResponse {
  items: AuditLogResponse[];
  total: number;
  page: number;
  limit: number;
}

type AuditLogRecord = Prisma.AuditLogGetPayload<Record<string, never>>;

@Injectable()
export class AuditService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AuditService.name);
  private pruneTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  onModuleInit(): void {
    void this.pruneOldLogs().catch(() => undefined);
    this.pruneTimer = setInterval(() => {
      void this.pruneOldLogs().catch(() => undefined);
    }, 24 * 60 * 60 * 1000);
    this.pruneTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.pruneTimer) {
      clearInterval(this.pruneTimer);
      this.pruneTimer = null;
    }
  }

  async record(input: CreateAuditLogInput): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          actorId: input.actorId ?? null,
          actorEmail: input.actorEmail ?? null,
          actorRole: input.actorRole ?? null,
          action: input.action,
          entityType: input.entityType ?? null,
          entityId: input.entityId ?? null,
          method: input.method,
          path: input.path,
          statusCode: input.statusCode ?? null,
          success: input.success,
          ip: input.ip ?? null,
          userAgent: input.userAgent ?? null,
          summary: input.summary ?? null,
          metadata:
            input.metadata === undefined
              ? undefined
              : (JSON.parse(JSON.stringify(input.metadata)) as Prisma.InputJsonValue),
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Failed to write audit log: ${message}`);
    }
  }

  async findAll(query: AuditLogQueryDto): Promise<AuditLogListResponse> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const where: Prisma.AuditLogWhereInput = {};

    if (query.actorEmail) where.actorEmail = query.actorEmail;
    if (query.action) where.action = query.action;
    if (query.entityType) where.entityType = query.entityType;
    if (query.success !== undefined) where.success = query.success;

    if (query.from || query.to) {
      where.createdAt = {
        ...(query.from ? { gte: new Date(query.from) } : {}),
        ...(query.to ? { lte: new Date(query.to) } : {}),
      };
    }

    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return {
      items: items.map(item => this.toResponse(item)),
      total,
      page,
      limit,
    };
  }

  async pruneOldLogs(): Promise<number> {
    const configured = Number(this.configService.get<string>('AUDIT_RETENTION_DAYS') ?? 180);
    const retentionDays = Number.isFinite(configured) && configured >= 1 ? configured : 180;
    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    const result = await this.prisma.auditLog.deleteMany({
      where: { createdAt: { lt: cutoff } },
    });
    if (result.count > 0) {
      this.logger.log(`Pruned ${result.count} audit log entries older than ${retentionDays} days`);
    }
    return result.count;
  }

  private toResponse(record: AuditLogRecord): AuditLogResponse {
    return {
      id: record.id,
      createdAt: record.createdAt,
      actorId: record.actorId ?? null,
      actorEmail: record.actorEmail ?? null,
      actorRole: record.actorRole ?? null,
      action: record.action,
      entityType: record.entityType ?? null,
      entityId: record.entityId ?? null,
      method: record.method,
      path: record.path,
      statusCode: record.statusCode ?? null,
      success: record.success,
      ip: record.ip ?? null,
      userAgent: record.userAgent ?? null,
      summary: record.summary ?? null,
      metadata: record.metadata ?? null,
    };
  }
}
