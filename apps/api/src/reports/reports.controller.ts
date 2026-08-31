import { Controller, Get, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { UserRole } from '@erd-task/shared';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { ReportsService } from './reports.service';
import { ReportFilterDto } from './dto/report-filter.dto';
import { toCsv } from './csv.util';

@Roles(UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN, UserRole.DEPARTMENT_MEMBER)
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('time-tracking')
  async timeTracking(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ReportFilterDto,
    @Res() res: Response,
  ) {
    const report = await this.reportsService.timeTrackingReport(actor, query);

    if (query.csv === 'true' && this.reportsService.isCsvExportEnabled()) {
      const rows = Object.entries(report.byUser).map(([userId, totalSeconds]) => ({ userId, totalSeconds }));
      const csv = toCsv(rows);
      // Plain @Res() (no passthrough) takes over the response entirely —
      // Nest skips its own send logic, which is what lets this bypass the
      // {success,data} envelope for a raw CSV body. Same pattern as
      // FilesController's raw-download route.
      res.set({ 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="time-tracking.csv"' });
      res.send(csv);
      return;
    }

    res.json({ success: true, data: report });
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN)
  @Get('request-metrics')
  requestMetrics(@CurrentUser() actor: AuthenticatedUser, @Query() query: ReportFilterDto) {
    return this.reportsService.requestMetrics(actor, query);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN)
  @Get('team-performance')
  teamPerformance(@CurrentUser() actor: AuthenticatedUser, @Query() query: ReportFilterDto) {
    return this.reportsService.teamPerformance(actor, query);
  }
}
