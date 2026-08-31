import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { UserRole } from '@erd-task/shared';
import { PrismaService } from '../common/prisma/prisma.service';
import { buildPaginationMeta } from '../common/dto/pagination-query.dto';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { QUEUE_SERVICE, QUEUE_NAMES, IQueueService } from '../queue/queue.interface';
import { ActivityLogFilterDto } from './dto/activity-log-filter.dto';

export interface RecordActivityInput {
  companyId: string | null;
  actorId: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  ip?: string | null;
  userAgent?: string | null;
}

const DEFAULT_RETENTION_DAYS = 90;

@Injectable()
export class ActivityLogsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Inject(QUEUE_SERVICE) private readonly queue: IQueueService,
  ) {
    this.queue.registerProcessor<RecordActivityInput>(QUEUE_NAMES.ACTIVITY_LOG, 'write', (data) =>
      this.write(data),
    );
  }

  // Public entry point — always goes through the queue (async, per the
  // Phase 5 requirement), never writes directly. Callers never await the
  // actual DB insert; a queue failure is logged, not thrown back at them
  // (see InlineQueueService/BullMqQueueService).
  async record(input: RecordActivityInput): Promise<void> {
    await this.queue.add<RecordActivityInput>(QUEUE_NAMES.ACTIVITY_LOG, 'write', input);
  }

  async findAll(actor: AuthenticatedUser, query: ActivityLogFilterDto) {
    const isAdmin = actor.role === UserRole.SUPER_ADMIN || actor.role === UserRole.COMPANY_ADMIN;

    const where: Prisma.ActivityLogWhereInput = {
      // Non-admins can only ever see their own actions — a query-supplied
      // actorId is honored only for SUPER_ADMIN/COMPANY_ADMIN, matching
      // the Phase 5 permission table ("Dept Member: hạn chế", "Viewer:
      // own only").
      actorId: isAdmin ? query.actorId : actor.id,
      ...(query.entityType ? { entityType: query.entityType } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.activityLog.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.activityLog.count({ where }),
    ]);
    return { items, meta: buildPaginationMeta(query.page, query.limit, total) };
  }

  // Bulk-deletes rows past the retention window. This is a data-lifecycle
  // operation, not a way to edit/remove an individual log entry — no
  // route lets anyone target one row (see the Phase 5 plan's note on the
  // "immutable but has retention" tension in the brief).
  async purgeExpired(days?: number): Promise<{ deleted: number }> {
    const retentionDays = days ?? Number(this.config.get<string>('ACTIVITY_LOG_RETENTION_DAYS') ?? DEFAULT_RETENTION_DAYS);
    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    const result = await this.prisma.activityLog.deleteMany({ where: { createdAt: { lt: cutoff } } });
    return { deleted: result.count };
  }

  private async write(input: RecordActivityInput): Promise<void> {
    await this.prisma.activityLog.create({
      data: {
        companyId: input.companyId,
        actorId: input.actorId,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        metadata: input.metadata as Prisma.InputJsonValue | undefined,
        ip: input.ip,
        userAgent: input.userAgent,
      },
    });
  }
}
