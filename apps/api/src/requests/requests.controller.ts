import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common';
import { UserRole } from '@erd-task/shared';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { RequestsService } from './requests.service';
import { CreateRequestDto } from './dto/create-request.dto';
import { UpdateRequestDto } from './dto/update-request.dto';
import { ListRequestsQueryDto } from './dto/list-requests-query.dto';
import { RequestActionDto } from './dto/request-action.dto';
import { ChangeProcessingStatusDto } from './dto/change-processing-status.dto';
import { ReassignRequestDto } from './dto/reassign-request.dto';

// Default for the controller: every write action. VIEWER is read-only, so
// it's added back in explicitly on the two GET handlers only (a
// method-level @Roles overrides the class-level one).
@Roles(UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN, UserRole.DEPARTMENT_MEMBER)
@Controller('requests')
export class RequestsController {
  constructor(private readonly requestsService: RequestsService) {}

  @Post()
  create(@CurrentUser() actor: AuthenticatedUser, @Body() dto: CreateRequestDto) {
    return this.requestsService.create(actor, dto);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN, UserRole.DEPARTMENT_MEMBER, UserRole.VIEWER)
  @Get()
  findAll(@CurrentUser() actor: AuthenticatedUser, @Query() query: ListRequestsQueryDto) {
    return this.requestsService.findAll(actor, query);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN, UserRole.DEPARTMENT_MEMBER, UserRole.VIEWER)
  @Get(':id')
  findOne(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.requestsService.findOne(actor, id);
  }

  @Patch(':id')
  update(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() dto: UpdateRequestDto) {
    return this.requestsService.update(actor, id, dto);
  }

  @Delete(':id')
  remove(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.requestsService.remove(actor, id);
  }

  // These are actions on an existing resource, not resource creation —
  // 200, not POST's default 201.
  @HttpCode(HttpStatus.OK)
  @Post(':id/submit')
  submit(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() dto: RequestActionDto) {
    return this.requestsService.submit(actor, id, dto);
  }

  @HttpCode(HttpStatus.OK)
  @Post(':id/cancel')
  cancel(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() dto: RequestActionDto) {
    return this.requestsService.cancel(actor, id, dto);
  }

  @HttpCode(HttpStatus.OK)
  @Post(':id/close')
  close(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() dto: RequestActionDto) {
    return this.requestsService.close(actor, id, dto);
  }

  @HttpCode(HttpStatus.OK)
  @Post(':id/claim')
  claim(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.requestsService.claim(actor, id);
  }

  @Patch(':id/processing-status')
  changeProcessingStatus(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: ChangeProcessingStatusDto,
  ) {
    return this.requestsService.changeProcessingStatus(actor, id, dto);
  }

  @HttpCode(HttpStatus.OK)
  @Post(':id/reassign')
  reassign(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() dto: ReassignRequestDto) {
    return this.requestsService.reassign(actor, id, dto);
  }
}
