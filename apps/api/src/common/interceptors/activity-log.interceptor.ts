import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Request } from 'express';
import { Observable, tap } from 'rxjs';
import { AuthenticatedUser } from '../types/authenticated-user';
import { ActivityLogsService } from '../../activity-logs/activity-logs.service';
import { deriveActivity } from './derive-activity.util';

const SENSITIVE_FIELDS = new Set(['password', 'newPassword', 'passwordHash', 'token', 'refreshToken']);

function sanitizeBody(body: unknown): Record<string, unknown> | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const entries = Object.entries(body as Record<string, unknown>).filter(
    ([key]) => !SENSITIVE_FIELDS.has(key),
  );
  return Object.fromEntries(entries);
}

// Global (APP_INTERCEPTOR): auto-logs every authenticated, mutating
// request (POST/PATCH/PUT/DELETE — GET is skipped, see
// derive-activity.util.ts) without each service needing to remember to
// call ActivityLogsService itself. Uses tap(), not map(), so it never
// touches the response value or its shape. Login is the one exception —
// it's @Public() so req.user isn't set yet when this runs; AuthService
// logs that case directly instead (see auth.service.ts).
@Injectable()
export class ActivityLogInterceptor implements NestInterceptor {
  constructor(private readonly activityLogsService: ActivityLogsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    const user = request.user as AuthenticatedUser | undefined;

    if (!user) {
      return next.handle();
    }

    const derived = deriveActivity(request.method, request.originalUrl ?? request.url);
    if (!derived) {
      return next.handle();
    }

    return next.handle().pipe(
      tap(() => {
        this.activityLogsService
          .record({
            companyId: user.companyId,
            actorId: user.id,
            action: derived.action,
            entityType: derived.entityType,
            entityId: derived.entityId,
            metadata: sanitizeBody(request.body),
            ip: request.ip,
            userAgent: request.headers['user-agent'] ?? null,
          })
          .catch(() => {
            // record() already logs internally on failure (queue ->
            // InlineQueueService/BullMqQueueService) — nothing more to do
            // here, and this must never affect the HTTP response.
          });
      }),
    );
  }
}
