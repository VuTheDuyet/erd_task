import { Controller, Delete, Get, Query } from '@nestjs/common';
import { UserRole } from '@erd-task/shared';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { ActivityLogsService } from './activity-logs.service';
import { ActivityLogFilterDto } from './dto/activity-log-filter.dto';

@Controller('activity-logs')
export class ActivityLogsController {
  constructor(private readonly activityLogsService: ActivityLogsService) {}

  // No @Roles restriction — every role can list activity logs, scope just
  // differs by role (enforced in the service, not here): admins see the
  // whole company, everyone else sees only their own actions.
  @Get()
  findAll(@CurrentUser() actor: AuthenticatedUser, @Query() query: ActivityLogFilterDto) {
    return this.activityLogsService.findAll(actor, query);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('purge')
  purge(@Query('days') days?: string) {
    return this.activityLogsService.purgeExpired(days ? Number(days) : undefined);
  }
}
