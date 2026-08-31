import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { UserRole } from '@erd-task/shared';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { TimeEntriesService } from './time-entries.service';
import { CreateTimeEntryDto } from './dto/create-time-entry.dto';
import { TimeEntryFilterDto } from './dto/time-entry-filter.dto';

@Roles(UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN, UserRole.DEPARTMENT_MEMBER)
@Controller('requests/:requestId/time-entries')
export class RequestTimeEntriesController {
  constructor(private readonly timeEntriesService: TimeEntriesService) {}

  @HttpCode(HttpStatus.OK)
  @Post('start')
  startTimer(@CurrentUser() actor: AuthenticatedUser, @Param('requestId') requestId: string) {
    return this.timeEntriesService.startTimer(actor, requestId);
  }

  // Manual entry — admin only, enforced in the service.
  @Post()
  createManual(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('requestId') requestId: string,
    @Body() dto: CreateTimeEntryDto,
  ) {
    return this.timeEntriesService.createManual(actor, requestId, dto);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN, UserRole.DEPARTMENT_MEMBER, UserRole.VIEWER)
  @Get()
  findAll(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('requestId') requestId: string,
    @Query() query: TimeEntryFilterDto,
  ) {
    return this.timeEntriesService.findAllForRequest(actor, requestId, query);
  }
}
