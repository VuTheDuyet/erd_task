import { BadRequestException, ForbiddenException, forwardRef, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CalendarEventType, Prisma, Request as RequestModel } from '@prisma/client';
import { UserRole } from '@erd-task/shared';
import { PrismaService } from '../common/prisma/prisma.service';
import { buildPaginationMeta } from '../common/dto/pagination-query.dto';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { resolveActingCompanyId } from '../common/utils/tenant-scope.util';
import { RequestsService } from '../requests/requests.service';
import { CreateCalendarEventDto } from './dto/create-calendar-event.dto';
import { UpdateCalendarEventDto } from './dto/update-calendar-event.dto';
import { CalendarFilterDto } from './dto/calendar-filter.dto';

const DEFAULT_MAX_RANGE_DAYS = 365;

@Injectable()
export class CalendarService {
  private readonly logger = new Logger(CalendarService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => RequestsService)) private readonly requestsService: RequestsService,
    private readonly config: ConfigService,
  ) {}

  async create(actor: AuthenticatedUser, dto: CreateCalendarEventDto) {
    const startDate = new Date(dto.startDate);
    const endDate = dto.endDate ? new Date(dto.endDate) : null;
    if (endDate && endDate <= startDate) {
      throw new BadRequestException({ code: 'INVALID_TIME_RANGE', message: 'endDate must be after startDate' });
    }

    let companyId = resolveActingCompanyId(actor, dto.companyId);
    let requestId: string | undefined;
    if (dto.requestId) {
      // Visibility + tenant check comes from findOne; the request's own
      // companyId is authoritative for a request-linked event, not
      // whatever the client passed.
      const request = await this.requestsService.findOne(actor, dto.requestId);
      companyId = request.companyId;
      requestId = request.id;
    }

    const isAdmin = actor.role === UserRole.SUPER_ADMIN || actor.role === UserRole.COMPANY_ADMIN;

    return this.prisma.calendarEvent.create({
      data: {
        companyId,
        userId: actor.id,
        title: dto.title,
        description: dto.description,
        eventType: dto.eventType,
        startDate,
        endDate,
        allDay: dto.allDay ?? false,
        requestId,
        isPublic: isAdmin ? (dto.isPublic ?? false) : false,
      },
    });
  }

  async findAll(actor: AuthenticatedUser, query: CalendarFilterDto) {
    const { from, to } = this.resolveWindow(query);

    const where: Prisma.CalendarEventWhereInput = {
      deletedAt: null,
      startDate: { gte: from, lte: to },
      OR: [{ userId: actor.id }, { isPublic: true }],
      ...(query.eventType ? { eventType: query.eventType } : {}),
      ...(actor.role === UserRole.SUPER_ADMIN && query.companyId ? { companyId: query.companyId } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.calendarEvent.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { startDate: 'asc' },
      }),
      this.prisma.calendarEvent.count({ where }),
    ]);
    return { items, meta: buildPaginationMeta(query.page, query.limit, total) };
  }

  async findOne(actor: AuthenticatedUser, id: string) {
    const event = await this.prisma.calendarEvent.findFirst({ where: { id, deletedAt: null } });
    if (!event || (event.userId !== actor.id && !event.isPublic)) {
      throw new NotFoundException({ code: 'CALENDAR_EVENT_NOT_FOUND', message: 'Calendar event not found' });
    }
    return event;
  }

  async update(actor: AuthenticatedUser, id: string, dto: UpdateCalendarEventDto) {
    const event = await this.getOwnedEvent(actor, id, 'edit this event');

    const startDate = dto.startDate ? new Date(dto.startDate) : event.startDate;
    const endDate = dto.endDate !== undefined ? (dto.endDate ? new Date(dto.endDate) : null) : event.endDate;
    if (endDate && endDate <= startDate) {
      throw new BadRequestException({ code: 'INVALID_TIME_RANGE', message: 'endDate must be after startDate' });
    }

    const isAdmin = actor.role === UserRole.SUPER_ADMIN || actor.role === UserRole.COMPANY_ADMIN;

    return this.prisma.calendarEvent.update({
      where: { id },
      data: {
        title: dto.title,
        description: dto.description,
        eventType: dto.eventType,
        startDate,
        endDate,
        allDay: dto.allDay,
        isPublic: isAdmin ? dto.isPublic : undefined,
      },
    });
  }

  async remove(actor: AuthenticatedUser, id: string) {
    await this.getOwnedEvent(actor, id, 'delete this event');
    await this.prisma.calendarEvent.update({ where: { id }, data: { deletedAt: new Date() } });
    return { deleted: true };
  }

  // Called by RequestsService after create/update whenever `deadline` may
  // have changed. Best-effort: a failure here is logged, never allowed to
  // break request creation/update — same "side effects don't block the
  // happy path" posture as notifications (Phase 5).
  async syncDeadlineEvent(request: RequestModel): Promise<void> {
    try {
      const existing = await this.prisma.calendarEvent.findFirst({
        where: { requestId: request.id, eventType: CalendarEventType.DEADLINE, deletedAt: null },
      });

      if (!request.deadline) {
        if (existing) {
          await this.prisma.calendarEvent.update({ where: { id: existing.id }, data: { deletedAt: new Date() } });
        }
        return;
      }

      if (existing) {
        await this.prisma.calendarEvent.update({
          where: { id: existing.id },
          data: { startDate: request.deadline, title: `Deadline: ${request.title}` },
        });
      } else {
        await this.prisma.calendarEvent.create({
          data: {
            companyId: request.companyId,
            userId: request.requesterId,
            title: `Deadline: ${request.title}`,
            eventType: CalendarEventType.DEADLINE,
            startDate: request.deadline,
            allDay: true,
            requestId: request.id,
            isPublic: false,
          },
        });
      }
    } catch (error) {
      this.logger.error(`Failed to sync deadline calendar event for request ${request.id}`, (error as Error)?.stack);
    }
  }

  private resolveWindow(query: CalendarFilterDto): { from: Date; to: Date } {
    const now = new Date();
    const defaultFrom = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const defaultTo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59));

    const from = query.from ? new Date(query.from) : defaultFrom;
    const to = query.to ? new Date(query.to) : defaultTo;

    const maxDays = Number(this.config.get<string>('CALENDAR_EVENT_MAX_DAYS') ?? DEFAULT_MAX_RANGE_DAYS);
    const spanDays = (to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000);
    if (spanDays < 0 || spanDays > maxDays) {
      throw new BadRequestException({
        code: 'INVALID_DATE_RANGE',
        message: `Date range must be between 0 and ${maxDays} days`,
      });
    }
    return { from, to };
  }

  private async getOwnedEvent(actor: AuthenticatedUser, id: string, action: string) {
    const event = await this.prisma.calendarEvent.findFirst({ where: { id, deletedAt: null } });
    const isOwner = event?.userId === actor.id;
    const isAdmin = actor.role === UserRole.SUPER_ADMIN || actor.role === UserRole.COMPANY_ADMIN;
    // Visibility (can this actor even see the event?) is a superset of
    // write eligibility (can they change it?) — a non-owner, non-admin
    // who can see a public event still can't edit it (403 below), while
    // anyone who can't see it at all gets 404, same as everywhere else.
    const isVisible = event && (isOwner || event.isPublic || isAdmin);
    if (!event || !isVisible) {
      throw new NotFoundException({ code: 'CALENDAR_EVENT_NOT_FOUND', message: 'Calendar event not found' });
    }
    if (!isOwner && !isAdmin) {
      throw new ForbiddenException(`Only the owner or a company admin can ${action}`);
    }
    return event;
  }
}
