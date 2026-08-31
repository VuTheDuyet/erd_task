import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, ProcessingStatus } from '@prisma/client';
import { UserRole } from '@erd-task/shared';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { TimeEntriesService } from '../time-entries/time-entries.service';
import { ReportFilterDto } from './dto/report-filter.dto';

const DEFAULT_RANGE_DAYS = 30;
const DEFAULT_MAX_RANGE_DAYS = 90;

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly timeEntriesService: TimeEntriesService,
    private readonly config: ConfigService,
  ) {}

  async timeTrackingReport(actor: AuthenticatedUser, query: ReportFilterDto) {
    const { from, to } = this.resolveRange(query);
    const isAdmin = this.isAdmin(actor);
    const targetUserId = isAdmin ? query.userId : actor.id;

    // TimeEntry has no companyId of its own — tenant scoping for the
    // company-wide (admin) case goes through the related Request instead.
    const companyScope: Prisma.TimeEntryWhereInput =
      actor.role === UserRole.SUPER_ADMIN
        ? query.companyId
          ? { request: { companyId: query.companyId } }
          : {}
        : { request: { companyId: actor.companyId as string } };

    const where: Prisma.TimeEntryWhereInput = {
      startedAt: { gte: from, lte: to },
      ...(targetUserId ? { userId: targetUserId } : {}),
      ...(query.requestId ? { requestId: query.requestId } : {}),
      ...companyScope,
    };

    const summary = await this.timeEntriesService.summarize(where);
    return { from, to, ...summary };
  }

  async requestMetrics(actor: AuthenticatedUser, query: ReportFilterDto) {
    this.assertAdmin(actor);
    const { from, to } = this.resolveRange(query);
    // Request already has companyId denormalized and is tenant-scoped by
    // the Prisma middleware for COMPANY_ADMIN automatically; only
    // SUPER_ADMIN needs an explicit filter, and only when they asked for one.
    const scope: Prisma.RequestWhereInput =
      actor.role === UserRole.SUPER_ADMIN && query.companyId ? { companyId: query.companyId } : {};

    const [createdCount, completed] = await Promise.all([
      this.prisma.request.count({ where: { createdAt: { gte: from, lte: to }, ...scope } }),
      this.prisma.request.findMany({
        where: { processingStatus: ProcessingStatus.COMPLETED, completedAt: { gte: from, lte: to }, ...scope },
        select: { createdAt: true, completedAt: true },
      }),
    ]);

    return {
      from,
      to,
      createdCount,
      completedCount: completed.length,
      avgCompletionSeconds: averageCompletionSeconds(completed),
    };
  }

  async teamPerformance(actor: AuthenticatedUser, query: ReportFilterDto) {
    this.assertAdmin(actor);
    const { from, to } = this.resolveRange(query);
    const scope: Prisma.DepartmentWhereInput =
      actor.role === UserRole.SUPER_ADMIN && query.companyId ? { companyId: query.companyId } : {};

    const departments = await this.prisma.department.findMany({
      where: { deletedAt: null, ...scope, ...(query.departmentId ? { id: query.departmentId } : {}) },
      select: { id: true, name: true },
    });

    const byDepartment = await Promise.all(
      departments.map(async (dept) => {
        const completed = await this.prisma.request.findMany({
          where: {
            departmentId: dept.id,
            processingStatus: ProcessingStatus.COMPLETED,
            completedAt: { gte: from, lte: to },
          },
          select: { createdAt: true, completedAt: true },
        });
        return {
          departmentId: dept.id,
          departmentName: dept.name,
          completedCount: completed.length,
          avgCompletionSeconds: averageCompletionSeconds(completed),
        };
      }),
    );

    return { from, to, departments: byDepartment };
  }

  resolveRange(query: ReportFilterDto): { from: Date; to: Date } {
    const maxDays = Number(this.config.get<string>('REPORT_MAX_RANGE_DAYS') ?? DEFAULT_MAX_RANGE_DAYS);
    const to = query.to ? new Date(query.to) : new Date();
    const from = query.from ? new Date(query.from) : new Date(to.getTime() - DEFAULT_RANGE_DAYS * 86_400_000);

    const spanDays = (to.getTime() - from.getTime()) / 86_400_000;
    if (spanDays < 0 || spanDays > maxDays) {
      throw new BadRequestException({
        code: 'INVALID_DATE_RANGE',
        message: `Date range must be between 0 and ${maxDays} days`,
      });
    }
    return { from, to };
  }

  isCsvExportEnabled(): boolean {
    return this.config.get<string>('REPORT_EXPORT_ENABLED') === 'true';
  }

  private isAdmin(actor: AuthenticatedUser): boolean {
    return actor.role === UserRole.SUPER_ADMIN || actor.role === UserRole.COMPANY_ADMIN;
  }

  private assertAdmin(actor: AuthenticatedUser): void {
    if (!this.isAdmin(actor)) {
      throw new ForbiddenException('Only a company admin can view this report');
    }
  }
}

function averageCompletionSeconds(rows: Array<{ createdAt: Date; completedAt: Date | null }>): number {
  if (rows.length === 0) return 0;
  const totalSeconds = rows.reduce((sum, r) => sum + ((r.completedAt as Date).getTime() - r.createdAt.getTime()) / 1000, 0);
  return Math.round(totalSeconds / rows.length);
}
