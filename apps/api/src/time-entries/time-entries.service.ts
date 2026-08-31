import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationType, Prisma, ProcessingStatus, StatusHistoryType, TimeEntryType } from '@prisma/client';
import { UserRole } from '@erd-task/shared';
import { PrismaService } from '../common/prisma/prisma.service';
import { buildPaginationMeta } from '../common/dto/pagination-query.dto';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { hasOverlap, TimeRange } from '../common/utils/time-range-overlap.util';
import { RequestsService } from '../requests/requests.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateTimeEntryDto } from './dto/create-time-entry.dto';
import { UpdateTimeEntryDto } from './dto/update-time-entry.dto';
import { TimeEntryFilterDto } from './dto/time-entry-filter.dto';

const ACTIVE_PROCESSING_STATUSES: ProcessingStatus[] = [
  ProcessingStatus.RECEIVED,
  ProcessingStatus.IN_PROGRESS,
  ProcessingStatus.WAITING_FOR_CLIENT,
];

type RequestWithIncludes = Awaited<ReturnType<RequestsService['findOne']>>;

@Injectable()
export class TimeEntriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly requestsService: RequestsService,
    private readonly notificationsService: NotificationsService,
    private readonly config: ConfigService,
  ) {}

  async startTimer(actor: AuthenticatedUser, requestId: string) {
    const request = await this.requestsService.findOne(actor, requestId);
    await this.assertAssigneeOrAdmin(actor, requestId);

    if (!request.processingStatus || !ACTIVE_PROCESSING_STATUSES.includes(request.processingStatus)) {
      throw new ConflictException({
        code: 'REQUEST_NOT_ACTIVE',
        message: 'The request must be RECEIVED, IN_PROGRESS, or WAITING_FOR_CLIENT to track time on it',
      });
    }

    const activeEntry = await this.prisma.timeEntry.findFirst({
      where: { userId: actor.id, type: TimeEntryType.TRACKED, endedAt: null },
    });
    if (activeEntry) {
      throw new ConflictException({
        code: 'ACTIVE_TIMER_EXISTS',
        message: 'You already have a running timer — stop it before starting another',
      });
    }

    const now = new Date();
    const shouldAdvanceToInProgress = request.processingStatus === ProcessingStatus.RECEIVED;

    const [entry] = await this.prisma.$transaction([
      this.prisma.timeEntry.create({
        data: { requestId, userId: actor.id, type: TimeEntryType.TRACKED, startedAt: now },
      }),
      ...(shouldAdvanceToInProgress
        ? [
            this.prisma.request.update({
              where: { id: requestId },
              data: { processingStatus: ProcessingStatus.IN_PROGRESS },
            }),
            this.prisma.requestStatusHistory.create({
              data: {
                requestId,
                statusType: StatusHistoryType.PROCESSING_STATUS,
                oldStatus: ProcessingStatus.RECEIVED,
                newStatus: ProcessingStatus.IN_PROGRESS,
                changedById: actor.id,
                note: 'Auto-advanced on timer start',
              },
            }),
          ]
        : []),
    ]);

    if (shouldAdvanceToInProgress) {
      await this.notifyStatusChanged(request, actor, ProcessingStatus.RECEIVED, ProcessingStatus.IN_PROGRESS);
    }

    return entry;
  }

  async stopTimer(actor: AuthenticatedUser, timeEntryId: string) {
    const { entry } = await this.getAccessibleEntry(actor, timeEntryId, 'stop this timer');

    if (entry.type !== TimeEntryType.TRACKED || entry.endedAt !== null) {
      throw new ConflictException({
        code: 'TIMER_NOT_ACTIVE',
        message: 'This time entry is not an active timer',
      });
    }

    const now = new Date();
    const durationSeconds = Math.max(1, Math.round((now.getTime() - entry.startedAt.getTime()) / 1000));
    const maxDuration = Number(this.config.get<string>('TIME_ENTRY_MAX_DURATION') ?? 86_400);
    if (durationSeconds > maxDuration) {
      throw new ConflictException({
        code: 'TIMER_TOO_LONG',
        message: `Timer exceeds the maximum allowed duration (${maxDuration}s) — stop it manually via a corrected entry`,
      });
    }

    return this.prisma.timeEntry.update({
      where: { id: timeEntryId },
      data: { endedAt: now, durationSeconds },
    });
  }

  async createManual(actor: AuthenticatedUser, requestId: string, dto: CreateTimeEntryDto) {
    if (actor.role !== UserRole.COMPANY_ADMIN && actor.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException('Only a company admin can create a manual time entry');
    }
    const request = await this.requestsService.findOne(actor, requestId);

    const targetUserId = dto.userId ?? actor.id;
    if (dto.userId) {
      const targetUser = await this.prisma.user.findFirst({
        where: { id: dto.userId, companyId: request.companyId, deletedAt: null },
      });
      if (!targetUser) {
        throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found in this company' });
      }
    }

    const startedAt = new Date(dto.startedAt);
    const endedAt = new Date(dto.endedAt);
    if (endedAt <= startedAt) {
      throw new BadRequestException({
        code: 'INVALID_TIME_RANGE',
        message: 'endedAt must be after startedAt',
      });
    }

    const durationSeconds = Math.round((endedAt.getTime() - startedAt.getTime()) / 1000);
    const maxDuration = Number(this.config.get<string>('TIME_ENTRY_MAX_DURATION') ?? 86_400);
    if (durationSeconds > maxDuration) {
      throw new BadRequestException({
        code: 'DURATION_TOO_LONG',
        message: `Entry duration exceeds the maximum allowed (${maxDuration}s)`,
      });
    }

    await this.assertNoOverlap(targetUserId, { start: startedAt, end: endedAt });

    return this.prisma.timeEntry.create({
      data: {
        requestId,
        userId: targetUserId,
        type: TimeEntryType.MANUAL,
        startedAt,
        endedAt,
        durationSeconds,
        description: dto.description,
        isBillable: dto.isBillable ?? true,
      },
    });
  }

  async findAllForRequest(actor: AuthenticatedUser, requestId: string, query: TimeEntryFilterDto) {
    await this.requestsService.findOne(actor, requestId);
    return this.list({ requestId, ...this.dateRangeAndUserFilter(query) }, query);
  }

  async findMine(actor: AuthenticatedUser, query: TimeEntryFilterDto) {
    return this.list({ userId: actor.id, ...this.dateRangeFilter(query) }, query);
  }

  async update(actor: AuthenticatedUser, id: string, dto: UpdateTimeEntryDto) {
    await this.getAccessibleEntry(actor, id, 'edit this time entry');
    return this.prisma.timeEntry.update({ where: { id }, data: dto });
  }

  async remove(actor: AuthenticatedUser, id: string) {
    await this.getAccessibleEntry(actor, id, 'delete this time entry');
    await this.prisma.timeEntry.delete({ where: { id } });
    return { deleted: true };
  }

  // Shared aggregator behind both /dashboard/my-time and the
  // /reports/time-tracking endpoints — one grouping implementation
  // instead of three near-duplicates.
  async summarize(where: Prisma.TimeEntryWhereInput) {
    const entries = await this.prisma.timeEntry.findMany({
      where,
      select: { userId: true, requestId: true, durationSeconds: true, startedAt: true },
    });

    const totalSeconds = entries.reduce((sum, e) => sum + (e.durationSeconds ?? 0), 0);
    const byUser = sumBy(entries, (e) => e.userId);
    const byRequest = sumBy(entries, (e) => e.requestId);
    const byDay = sumBy(entries, (e) => e.startedAt.toISOString().slice(0, 10));

    return { totalSeconds, count: entries.length, byUser, byRequest, byDay };
  }

  private async list(where: Prisma.TimeEntryWhereInput, query: TimeEntryFilterDto) {
    const [items, total] = await Promise.all([
      this.prisma.timeEntry.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { startedAt: 'desc' },
      }),
      this.prisma.timeEntry.count({ where }),
    ]);
    return { items, meta: buildPaginationMeta(query.page, query.limit, total) };
  }

  private dateRangeFilter(query: TimeEntryFilterDto): Prisma.TimeEntryWhereInput {
    if (!query.from && !query.to) return {};
    return {
      startedAt: {
        ...(query.from ? { gte: new Date(query.from) } : {}),
        ...(query.to ? { lte: new Date(query.to) } : {}),
      },
    };
  }

  private dateRangeAndUserFilter(query: TimeEntryFilterDto): Prisma.TimeEntryWhereInput {
    return {
      ...(query.userId ? { userId: query.userId } : {}),
      ...this.dateRangeFilter(query),
    };
  }

  private async assertNoOverlap(userId: string, candidate: TimeRange, excludeEntryId?: string) {
    // Bounded window (48h either side) rather than every entry this user
    // has ever logged — plenty for a real overlap check without an
    // unbounded table scan.
    const windowStart = new Date(candidate.start.getTime() - 2 * 24 * 60 * 60 * 1000);
    const windowEnd = new Date((candidate.end?.getTime() ?? candidate.start.getTime()) + 2 * 24 * 60 * 60 * 1000);

    const nearby = await this.prisma.timeEntry.findMany({
      where: {
        userId,
        startedAt: { gte: windowStart, lte: windowEnd },
        ...(excludeEntryId ? { id: { not: excludeEntryId } } : {}),
      },
      select: { startedAt: true, endedAt: true },
    });

    const existingRanges: TimeRange[] = nearby.map((e) => ({ start: e.startedAt, end: e.endedAt }));
    if (hasOverlap(candidate, existingRanges)) {
      throw new ConflictException({
        code: 'TIME_ENTRY_OVERLAP',
        message: 'This time range overlaps an existing entry for this user',
      });
    }
  }

  private async assertAssigneeOrAdmin(actor: AuthenticatedUser, requestId: string) {
    if (actor.role === UserRole.SUPER_ADMIN || actor.role === UserRole.COMPANY_ADMIN) return;
    const activeAssignment = await this.prisma.requestAssignment.findFirst({
      where: { requestId, userId: actor.id, isMainAssignee: true, unassignedAt: null },
    });
    if (!activeAssignment) {
      throw new ForbiddenException('Only the assigned handler or a company admin can track time on this request');
    }
  }

  // A time entry has no companyId of its own — tenant + visibility come
  // from its parent request, same pattern as MessagesService/FilesService.
  private async getAccessibleEntry(actor: AuthenticatedUser, id: string, action: string) {
    const entry = await this.prisma.timeEntry.findFirst({ where: { id } });
    if (!entry) {
      throw new NotFoundException({ code: 'TIME_ENTRY_NOT_FOUND', message: 'Time entry not found' });
    }
    await this.requestsService.findOne(actor, entry.requestId);

    const isOwner = entry.userId === actor.id;
    const isAdmin = actor.role === UserRole.COMPANY_ADMIN || actor.role === UserRole.SUPER_ADMIN;
    if (!isOwner && !isAdmin) {
      throw new ForbiddenException(`Only the owner or a company admin can ${action}`);
    }
    return { entry };
  }

  private async notifyStatusChanged(
    request: RequestWithIncludes,
    actor: AuthenticatedUser,
    oldStatus: string,
    newStatus: string,
  ) {
    const assigneeId = request.assignments[0]?.userId;
    await this.notificationsService.notifyMany([request.requesterId, assigneeId], actor.id, {
      companyId: request.companyId,
      type: NotificationType.STATUS_CHANGED,
      title: 'Request status changed',
      content: `"${request.title}" moved from ${oldStatus} to ${newStatus}`,
      data: { requestId: request.id, oldStatus, newStatus },
      emailData: { requestTitle: request.title, requestId: request.id, oldStatus, newStatus },
    });
  }
}

function sumBy<T extends { durationSeconds: number | null }>(
  items: T[],
  keyFn: (item: T) => string,
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const item of items) {
    const key = keyFn(item);
    result[key] = (result[key] ?? 0) + (item.durationSeconds ?? 0);
  }
  return result;
}
