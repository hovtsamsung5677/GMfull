import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Injectable,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  auditClientIp,
  auditEntityTypeFor,
  normalizeAuditPath,
  sanitizeAuditValue,
  type AuditedRequest,
} from './audit.interceptor';
import { AuditService } from './audit.service';

function shouldLogDenied(method: string, path: string): boolean {
  if (!(path.startsWith('/admin/') || path.startsWith('/auth/'))) return false;
  return method !== 'OPTIONS';
}

function errorMessage(exception: HttpException): string {
  const response = exception.getResponse();
  if (typeof response === 'string') return response;
  if (response && typeof response === 'object') {
    const message = (response as Record<string, unknown>).message;
    if (typeof message === 'string') return message;
    if (Array.isArray(message)) return message.filter(item => typeof item === 'string').join('; ');
  }
  return exception.message;
}

@Catch(HttpException)
@Injectable()
export class AuditExceptionFilter implements ExceptionFilter {
  constructor(private readonly auditService: AuditService) {}

  async catch(exception: HttpException, host: ArgumentsHost): Promise<void> {
    if (host.getType() !== 'http') {
      throw exception;
    }
    const http = host.switchToHttp();
    const req = http.getRequest<AuditedRequest & Request>();
    const res = http.getResponse<Response>();
    const status = exception.getStatus();

    if (
      !req.__auditHandled &&
      status === 403 &&
      shouldLogDenied((req.method ?? '').toUpperCase(), normalizeAuditPath(req.originalUrl || req.url || ''))
    ) {
      const method = (req.method ?? '').toUpperCase();
      const rawPath = req.originalUrl || req.url || '';
      const path = normalizeAuditPath(rawPath);
      const segments = path.split('/').filter(Boolean);
      const actor = req.user;
      const message = errorMessage(exception);
      await this.auditService.record({
        actorId: actor?.id ?? null,
        actorEmail: actor?.email ?? null,
        actorRole: actor?.role ?? null,
        action: 'ACCESS_DENIED',
        entityType: auditEntityTypeFor(segments),
        method,
        path: rawPath.split('?')[0],
        statusCode: status,
        success: false,
        ip: auditClientIp(req),
        userAgent:
          typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
        summary: `ACCESS_DENIED ${path}`,
        metadata: {
          query: sanitizeAuditValue(req.query ?? {}),
          body: sanitizeAuditValue(req.body),
          error: sanitizeAuditValue(message),
        },
      });
    }

    const body = exception.getResponse();
    res.status(status).json(
      typeof body === 'string' ? { statusCode: status, message: body } : body,
    );
  }
}
