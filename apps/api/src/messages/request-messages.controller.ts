import { Body, Controller, Get, Param, Post, Query, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { UserRole } from '@erd-task/shared';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { MessagesService } from './messages.service';
import { CreateMessageDto } from './dto/create-message.dto';
import { MessageFilterDto } from './dto/message-filter.dto';

@Roles(UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN, UserRole.DEPARTMENT_MEMBER)
@Controller('requests/:requestId/messages')
export class RequestMessagesController {
  constructor(private readonly messagesService: MessagesService) {}

  @Post()
  @UseInterceptors(FilesInterceptor('files'))
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('requestId') requestId: string,
    @Body() dto: CreateMessageDto,
    @UploadedFiles() files?: Express.Multer.File[],
  ) {
    return this.messagesService.create(actor, requestId, dto, files ?? []);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN, UserRole.DEPARTMENT_MEMBER, UserRole.VIEWER)
  @Get()
  findAll(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('requestId') requestId: string,
    @Query() query: MessageFilterDto,
  ) {
    return this.messagesService.findAll(actor, requestId, query);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN, UserRole.DEPARTMENT_MEMBER, UserRole.VIEWER)
  @Get(':id')
  findOne(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('requestId') requestId: string,
    @Param('id') id: string,
  ) {
    return this.messagesService.findOne(actor, requestId, id);
  }
}
