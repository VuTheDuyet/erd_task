import { Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { NotificationsService } from './notifications.service';
import { NotificationFilterDto } from './dto/notification-filter.dto';

// No @Roles restriction — every authenticated role manages their own
// notifications (§ Phase 5 permission table: all four roles).
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  findAll(@CurrentUser() actor: AuthenticatedUser, @Query() query: NotificationFilterDto) {
    return this.notificationsService.findAll(actor, query);
  }

  @HttpCode(HttpStatus.OK)
  @Patch(':id/read')
  markAsRead(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.notificationsService.markAsRead(actor, id);
  }

  @HttpCode(HttpStatus.OK)
  @Post('mark-all-read')
  markAllAsRead(@CurrentUser() actor: AuthenticatedUser) {
    return this.notificationsService.markAllAsRead(actor);
  }
}
