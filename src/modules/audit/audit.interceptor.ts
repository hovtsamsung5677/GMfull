import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { catchError, concatMap, from, mergeMap, throwError, type Observable } from 'rxjs';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from './audit.service';

export interface AuditedRequest extends Request {
  user?: AuthenticatedUser;
  __auditHandled?: boolean;
}

const ENTITY_BY_AREA: Record<string, string> = {
  users: 'USER',
  roles: 'ROLE',
  categories: 'CATEGORY',
  tenants: 'TENANT',
  stores: 'STORE',
  floors: 'FLOOR',
  'floor-textures': 'FLOOR_TEXTURE',
  'map-objects': 'MAP_OBJECT',
  promotions: 'PROMOTION',
  'header-banners': 'HEADER_BANNER',
  'ad-campaigns': 'AD_CAMPAIGN',
  'ad-creatives': 'AD_CREATIVE',
  'ad-slots': 'AD_SLOT',
  'ad-campaign-assignments': 'AD_CAMPAIGN_ASSIGNMENT',
  'route-nodes': 'ROUTE_NODE',
  'route-edges': 'ROUTE_EDGE',
  'route-maintenance': 'ROUTE_MAINTENANCE',
  panels: 'PANEL',
  'system-settings': 'SYSTEM_SETTING',
  'escalator-schedule': 'ESCALATOR_SCHEDULE',
  'route-theme': 'ROUTE_THEME',
  backups: 'BACKUP',
  'file-assets': 'FILE_ASSET',
  analytics: 'ANALYTICS',
  'audit-logs': 'AUDIT_LOG',
};

const SNAPSHOT_MODELS: Record<string, { delegate: string; idField: string; idParam: string }> = {
  users: { delegate: 'user', idField: 'id', idParam: 'id' },
  roles: { delegate: 'role', idField: 'id', idParam: 'id' },
  categories: { delegate: 'category', idField: 'id', idParam: 'id' },
  tenants: { delegate: 'tenant', idField: 'id', idParam: 'id' },
  stores: { delegate: 'store', idField: 'id', idParam: 'id' },
  floors: { delegate: 'floor', idField: 'id', idParam: 'id' },
  'floor-textures': { delegate: 'floorTexture', idField: 'id', idParam: 'id' },
  'map-objects': { delegate: 'mapObject', idField: 'id', idParam: 'id' },
  promotions: { delegate: 'promotion', idField: 'id', idParam: 'id' },
  'header-banners': { delegate: 'headerBanner', idField: 'id', idParam: 'id' },
  'ad-campaigns': { delegate: 'adCampaign', idField: 'id', idParam: 'id' },
  'ad-creatives': { delegate: 'adCreative', idField: 'id', idParam: 'id' },
  'ad-slots': { delegate: 'adSlot', idField: 'id', idParam: 'id' },
  'ad-campaign-assignments': {
    delegate: 'adCampaignAssignment',
    idField: 'id',
    idParam: 'id',
  },
  'route-nodes': { delegate: 'routeNode', idField: 'id', idParam: 'id' },
  'route-edges': { delegate: 'routeEdge', idField: 'id', idParam: 'id' },
  panels: { delegate: 'panel', idField: 'id', idParam: 'id' },
  'file-assets': { delegate: 'fileAsset', idField: 'id', idParam: 'id' },
  'system-settings': { delegate: 'systemSetting', idField: 'key', idParam: 'key' },
};

export interface AuditSnapshotInfo {
  delegate: string;
  idField: string;
  idValue: string;
}

export function diffAuditValues(
  before: unknown,
  after: unknown,
): Record<string, { from: unknown; to: unknown }> | null {
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') {
    return null;
  }
  const beforeRecord = before as Record<string, unknown>;
  const afterRecord = after as Record<string, unknown>;
  const ignored = new Set(['updatedAt', 'createdAt']);
  const keys = new Set([...Object.keys(beforeRecord), ...Object.keys(afterRecord)]);
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of keys) {
    if (ignored.has(key)) continue;
    const from = beforeRecord[key] ?? null;
    const to = afterRecord[key] ?? null;
    if (JSON.stringify(from) !== JSON.stringify(to)) {
      changes[key] = { from, to };
    }
  }
  return Object.keys(changes).length > 0 ? changes : null;
}

function resolveSnapshotInfo(
  method: string,
  segments: string[],
  params: Record<string, unknown>,
): AuditSnapshotInfo | null {
  if (segments[0] !== 'admin') return null;
  const area = segments[1] ?? '';

  if (method === 'PATCH' && area === 'route-theme') {
    return { delegate: 'systemSetting', idField: 'key', idValue: 'ui.route-theme' };
  }
  if (method === 'PATCH' && area === 'escalator-schedule') {
    return { delegate: 'systemSetting', idField: 'key', idValue: 'routing.escalators' };
  }
  if (area === 'route-maintenance') {
    const target = segments[2];
    if (target === 'nodes' && typeof params.nodeId === 'string') {
      return { delegate: 'routeNode', idField: 'id', idValue: params.nodeId };
    }
    if (target === 'edges' && typeof params.edgeId === 'string') {
      return { delegate: 'routeEdge', idField: 'id', idValue: params.edgeId };
    }
    return null;
  }
  if (method === 'POST') return null;
  if (segments.length !== 3) return null;

  const mapping = SNAPSHOT_MODELS[area];
  if (!mapping) return null;
  const rawId = params[mapping.idParam] ?? segments[2];
  if (typeof rawId !== 'string' || !rawId) return null;
  return { delegate: mapping.delegate, idField: mapping.idField, idValue: rawId };
}

const SENSITIVE_KEY = /pass(word)?|token|secret|authorization|cookie|api[-_]?key/i;

export function sanitizeAuditValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();
  if (depth >= 4) return '[nested]';
  if (Array.isArray(value)) {
    return value.slice(0, 50).map(item => sanitizeAuditValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>).slice(0, 60)) {
      output[key] = SENSITIVE_KEY.test(key) ? '[REDACTED]' : sanitizeAuditValue(nested, depth + 1);
    }
    return output;
  }
  return String(value);
}

export function normalizeAuditPath(raw: string): string {
  const withoutQuery = raw.split('?')[0] || '';
  return withoutQuery.replace(/^\/api(?=\/|$)/, '') || '/';
}

export function auditEntityTypeFor(segments: string[]): string | null {
  if (segments[0] === 'auth') return 'AUTH';
  if (segments[0] !== 'admin') return null;
  const area = segments[1] ?? '';
  if (area === 'floors' && segments[3] === 'infrastructure-icons') return 'FLOOR_ICON';
  return ENTITY_BY_AREA[area] ?? (area ? area.replace(/-/g, '_').toUpperCase() : null);
}

function actionFor(method: string, segments: string[], success: boolean, statusCode: number | null): string {
  const area = segments[1] ?? '';
  const sub = segments[0] === 'auth' ? (segments[1] ?? '') : (segments[2] ?? '');

  if (segments[0] === 'auth') {
    if (sub === 'login') return success ? 'LOGIN' : 'LOGIN_FAILED';
    if (sub === 'logout') return 'LOGOUT';
    if (sub === 'logout-all') return 'LOGOUT_ALL';
    return method.toUpperCase();
  }
  if (segments[0] !== 'auth' && !success && (statusCode === 401 || statusCode === 403)) {
    return 'ACCESS_DENIED';
  }
  if (area === 'backups') {
    if (sub === 'run') return 'BACKUP_CREATE';
    if (method === 'GET' && (sub === 'database' || sub === 'full' || sub === 'stored')) {
      return 'BACKUP_DOWNLOAD';
    }
    if (method === 'DELETE') return 'BACKUP_DELETE';
  }
  if (area === 'analytics' && (sub === 'export' || segments[1] === 'analytics-export')) {
    return 'EXPORT';
  }
  if (area === 'route-maintenance') {
    const last = segments[segments.length - 1];
    if (last === 'block') return 'BLOCK';
    if (last === 'unblock') return 'UNBLOCK';
  }
  if (area === 'file-assets' && sub === 'upload') return 'UPLOAD';
  if (method === 'POST') return 'CREATE';
  if (method === 'PATCH' || method === 'PUT') return 'UPDATE';
  if (method === 'DELETE') return 'DELETE';
  return method.toUpperCase();
}

function shouldAudit(method: string, normalizedPath: string): boolean {
  if (normalizedPath === '/auth/login' || normalizedPath === '/auth/logout' || normalizedPath === '/auth/logout-all') {
    return true;
  }
  if (!normalizedPath.startsWith('/admin/')) return false;
  if (method !== 'GET') return true;
  if (
    normalizedPath.startsWith('/admin/backups/database') ||
    normalizedPath.startsWith('/admin/backups/full') ||
    normalizedPath.startsWith('/admin/backups/stored/') ||
    normalizedPath.startsWith('/admin/analytics/export/')
  ) {
    return true;
  }
  return false;
}

function entityIdFor(segments: string[], params: Record<string, unknown>, response: unknown): string | null {
  const body = response && typeof response === 'object' ? (response as Record<string, unknown>) : null;
  const fromBody = body?.id;
  if (typeof fromBody === 'string' && fromBody) return fromBody;
  if (typeof params.id === 'string') return params.id;
  if (typeof params.key === 'string') return params.key;
  if (typeof params.filename === 'string') return params.filename;
  const candidate = segments[2];
  if (candidate && candidate !== 'stored' && candidate !== 'run') return candidate;
  return null;
}

export function auditClientIp(req: AuditedRequest): string | null {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) return forwarded[0];
  return req.ip || req.socket?.remoteAddress || null;
}

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(
    private readonly auditService: AuditService,
    private readonly prisma: PrismaService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();

    const http = context.switchToHttp();
    const req = http.getRequest<AuditedRequest>();
    const res = http.getResponse<Response>();
    const method = (req.method ?? '').toUpperCase();
    const rawPath = req.originalUrl || req.url || '';
    const path = normalizeAuditPath(rawPath);
    if (!shouldAudit(method, path)) return next.handle();
    req.__auditHandled = true;

    const startedAt = Date.now();
    const segments = path.split('/').filter(Boolean);
    const base = {
      method,
      path: rawPath.split('?')[0],
      ip: auditClientIp(req),
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
      params: (req.params ?? {}) as Record<string, unknown>,
      query: (req.query ?? {}) as Record<string, unknown>,
      body: req.body as unknown,
      startedAt,
      segments,
    };
    const snapshotInfo = resolveSnapshotInfo(method, segments, base.params);

    return from(this.captureSnapshot(snapshotInfo)).pipe(
      mergeMap(before =>
        next.handle().pipe(
          concatMap(async data => {
            const after =
              snapshotInfo && method !== 'DELETE'
                ? await this.captureSnapshot(snapshotInfo)
                : null;
            await this.writeLog(req, base, data, res.statusCode, null, {
              info: snapshotInfo,
              before,
              after,
            });
            return data;
          }),
          catchError(error => {
            const statusCode = error instanceof HttpException ? error.getStatus() : 500;
            return from(
              this.writeLog(req, base, null, statusCode, error, {
                info: snapshotInfo,
                before,
                after: null,
              }),
            ).pipe(mergeMap(() => throwError(() => error)));
          }),
        ),
      ),
    );
  }

  private async captureSnapshot(info: AuditSnapshotInfo | null): Promise<unknown> {
    if (!info) return null;
    try {
      const delegate = (
        this.prisma as unknown as Record<
          string,
          { findUnique?: (args: unknown) => Promise<unknown> } | undefined
        >
      )[info.delegate];
      if (!delegate?.findUnique) return null;
      return await delegate.findUnique({
        where: { [info.idField]: info.idValue },
      });
    } catch {
      return null;
    }
  }

  private async writeLog(
    req: AuditedRequest,
    base: {
      method: string;
      path: string;
      ip: string | null;
      userAgent: string | null;
      params: Record<string, unknown>;
      query: Record<string, unknown>;
      body: unknown;
      startedAt: number;
      segments: string[];
    },
    response: unknown,
    statusCode: number,
    error: unknown,
    snapshot?: {
      info: AuditSnapshotInfo | null;
      before: unknown;
      after: unknown;
    },
  ): Promise<void> {
    const success = !error && statusCode < 400;
    const authUser = req.user;
    const responseBody =
      response && typeof response === 'object' ? (response as Record<string, unknown>) : null;
    const responseUser =
      responseBody?.user && typeof responseBody.user === 'object'
        ? (responseBody.user as Record<string, unknown>)
        : null;
    const requestBody =
      base.body && typeof base.body === 'object' ? (base.body as Record<string, unknown>) : null;

    const actorId =
      authUser?.id ??
      (typeof responseUser?.id === 'string' ? responseUser.id : null);
    const actorEmail =
      authUser?.email ??
      (typeof responseUser?.email === 'string' ? responseUser.email : null) ??
      (typeof requestBody?.email === 'string' && base.segments[0] === 'auth' ? requestBody.email : null);
    const actorRole =
      authUser?.role ??
      (typeof responseUser?.role === 'string' ? responseUser.role : null);

    const entityType = auditEntityTypeFor(base.segments);
    const action = actionFor(base.method, base.segments, success, statusCode);
    const entityId = entityIdFor(base.segments, base.params, response);

    const snapshotMeta: Record<string, unknown> = {};
    let changedFields: string[] = [];
    if (success && snapshot) {
      if (snapshot.info && snapshot.before) {
        if (base.method === 'DELETE') {
          snapshotMeta.deleted = sanitizeAuditValue(snapshot.before);
        } else {
          const afterSource =
            snapshot.after ??
            (response && typeof response === 'object' ? response : null);
          if (afterSource && typeof afterSource === 'object') {
            const changes = diffAuditValues(
              sanitizeAuditValue(snapshot.before),
              sanitizeAuditValue(afterSource),
            );
            if (changes) {
              snapshotMeta.changes = changes;
              changedFields = Object.keys(changes);
            }
          }
        }
      } else if (base.method === 'POST' && response && typeof response === 'object') {
        snapshotMeta.created = sanitizeAuditValue(response);
      }
    }

    const fieldsSuffix =
      changedFields.length > 0
        ? `: ${changedFields.slice(0, 8).join(', ')}${changedFields.length > 8 ? '…' : ''}`
        : '';

    await this.auditService.record({
      actorId,
      actorEmail,
      actorRole,
      action,
      entityType,
      entityId,
      method: base.method,
      path: base.path,
      statusCode,
      success,
      ip: base.ip,
      userAgent: base.userAgent,
      summary: `${action}${entityType ? ` ${entityType}` : ''}${entityId ? ` #${entityId}` : ''}${fieldsSuffix}`,
      metadata: {
        params: sanitizeAuditValue(base.params),
        query: sanitizeAuditValue(base.query),
        body: sanitizeAuditValue(base.body),
        ...snapshotMeta,
        durationMs: Date.now() - base.startedAt,
        ...(error
          ? {
              error:
                error instanceof HttpException
                  ? sanitizeAuditValue(error.getResponse())
                  : error instanceof Error
                    ? error.message
                    : String(error),
            }
          : {}),
      },
    });
  }
}
