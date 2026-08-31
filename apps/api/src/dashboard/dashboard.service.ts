import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, ProcessingStatus, RequestStatus } from '@prisma/client';
import { UserRole } from '@erd-task/shared';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { CACHE_SERVICE, ICacheService } from '../cache/cache.interface';
import { TimeEntriesService } from '../time-entries/time-entries.service';
import { CalendarService } from '../calendar/calendar.service';
import { ReportsService } from '../reports/reports.service';

const DEFAULT_TTL_SECONDS = 60;
const TERMINAL_PROCESSING = [ProcessingStatus.COMPLETED, ProcessingStatus.CANCELLED_BY_HANDLER];

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Inject(CACHE_SERVICE) private readonly cache: ICacheService,
    private readonly timeEntriesService: TimeEntriesService,
    private readonly calendarService: CalendarService,
    private readonly reportsService: ReportsService,
  ) {}

  async getOverview(actor: AuthenticatedUser) {
    return this.cached(this.key('overview', actor), async () => {
      switch (actor.role) {
        case UserRole.SUPER_ADMIN: {
          const [totalCompanies, totalUsers, totalRequests] = await Promise.all([
            this.prisma.company.count({ where: { deletedAt: null } }),
            this.prisma.user.count({ where: { deletedAt: null } }),
            this.prisma.request.count({ where: { deletedAt: null } }),
          ]);
          return { scope: 'GLOBAL', totalCompanies, totalUsers, totalRequests };
        }
        case UserRole.COMPANY_ADMIN: {
          const [totalUsers, totalDepartments, pendingRequests] = await Promise.all([
            this.prisma.user.count({ where: { deletedAt: null } }),
            this.prisma.department.count({ where: { deletedAt: null } }),
            this.prisma.request.count({
              where: { deletedAt: null, processingStatus: { notIn: TERMINAL_PROCESSING } },
            }),
          ]);
          return { scope: 'COMPANY', totalUsers, totalDepartments, pendingRequests };
        }
        case UserRole.DEPARTMENT_MEMBER: {
          const [myCreatedRequests, myAssignedRequests, pendingTasks] = await Promise.all([
            this.prisma.request.count({ where: { deletedAt: null, requesterId: actor.id } }),
            this.prisma.request.count({
              where: { deletedAt: null, assignments: { some: { userId: actor.id, unassignedAt: null } } },
            }),
            this.prisma.request.count({
              where: {
                deletedAt: null,
                assignments: { some: { userId: actor.id, unassignedAt: null } },
                processingStatus: { notIn: TERMINAL_PROCESSING },
              },
            }),
          ]);
          return { scope: 'PERSONAL', myCreatedRequests, myAssignedRequests, pendingTasks };
        }
        case UserRole.VIEWER:
        default: {
          const myRequests = await this.prisma.request.count({
            where: { deletedAt: null, requesterId: actor.id, requestStatus: { in: [RequestStatus.DRAFT, RequestStatus.SUBMITTED] } },
          });
          return { scope: 'PERSONAL', myRequests };
        }
      }
    });
  }

  async getRequestStats(actor: AuthenticatedUser) {
    return this.cached(this.key('requests', actor), async () => {
      const scope = this.personalScopeOrEmpty(actor);
      const where: Prisma.RequestWhereInput = { deletedAt: null, ...scope };

      const [byRequestStatus, byProcessingStatus, byPriority] = await Promise.all([
        this.prisma.request.groupBy({ by: ['requestStatus'], where, _count: true }),
        this.prisma.request.groupBy({ by: ['processingStatus'], where, _count: true }),
        this.prisma.request.groupBy({ by: ['priority'], where, _count: true }),
      ]);

      return {
        byRequestStatus: toCountMap(byRequestStatus, 'requestStatus'),
        byProcessingStatus: toCountMap(byProcessingStatus, 'processingStatus'),
        byPriority: toCountMap(byPriority, 'priority'),
      };
    });
  }

  async getTeamStats(actor: AuthenticatedUser, departmentId?: string) {
    if (actor.role !== UserRole.SUPER_ADMIN && actor.role !== UserRole.COMPANY_ADMIN) {
      throw new ForbiddenException('Only a company admin can view team stats');
    }
    return this.reportsService.teamPerformance(actor, { departmentId });
  }

  async getMyTime(actor: AuthenticatedUser, from?: string, to?: string) {
    const where: Prisma.TimeEntryWhereInput = {
      userId: actor.id,
      ...(from || to
        ? { startedAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } }
        : {}),
    };
    return this.timeEntriesService.summarize(where);
  }

  async getCalendar(actor: AuthenticatedUser, from?: string, to?: string) {
    return this.calendarService.findAll(actor, { from, to, page: 1, limit: 100 });
  }

  async getReportsSummary(actor: AuthenticatedUser) {
    return this.reportsService.timeTrackingReport(actor, {});
  }

  private personalScopeOrEmpty(actor: AuthenticatedUser): Prisma.RequestWhereInput {
    if (actor.role === UserRole.SUPER_ADMIN || actor.role === UserRole.COMPANY_ADMIN) return {};
    return { OR: [{ requesterId: actor.id }, { assignments: { some: { userId: actor.id } } }] };
  }

  private key(name: string, actor: AuthenticatedUser): string {
    return `dashboard:${name}:${actor.companyId ?? 'global'}:${actor.role}:${actor.id}`;
  }

  private async cached<T>(key: string, compute: () => Promise<T>): Promise<T> {
    const hit = await this.cache.get<T>(key);
    if (hit !== undefined) return hit;
    const value = await compute();
    const ttl = Number(this.config.get<string>('DASHBOARD_CACHE_TTL_SECONDS') ?? DEFAULT_TTL_SECONDS);
    await this.cache.set(key, value, ttl);
    return value;
  }
}

function toCountMap<K extends string>(
  rows: Array<Record<string, unknown> & { _count: number }>,
  field: K,
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const row of rows) {
    const value = row[field];
    result[value === null ? 'null' : String(value)] = row._count;
  }
  return result;
}
