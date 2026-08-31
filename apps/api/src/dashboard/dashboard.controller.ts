import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { DashboardService } from './dashboard.service';

// No @Roles restriction on the controller — every endpoint's data is
// scoped per-role inside DashboardService (team stats specifically
// throws 403 for non-admins there, rather than being blocked at the
// route level, since every other endpoint here IS open to every role).
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('overview')
  overview(@CurrentUser() actor: AuthenticatedUser) {
    return this.dashboardService.getOverview(actor);
  }

  @Get('requests')
  requests(@CurrentUser() actor: AuthenticatedUser) {
    return this.dashboardService.getRequestStats(actor);
  }

  @Get('team')
  team(@CurrentUser() actor: AuthenticatedUser, @Query('departmentId') departmentId?: string) {
    return this.dashboardService.getTeamStats(actor, departmentId);
  }

  @Get('my-time')
  myTime(@CurrentUser() actor: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.dashboardService.getMyTime(actor, from, to);
  }

  @Get('calendar')
  calendar(@CurrentUser() actor: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.dashboardService.getCalendar(actor, from, to);
  }

  @Get('reports')
  reports(@CurrentUser() actor: AuthenticatedUser) {
    return this.dashboardService.getReportsSummary(actor);
  }
}
