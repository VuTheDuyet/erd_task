import { BadRequestException, Controller, Get, Param, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { UserRole } from '@erd-task/shared';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { FilesService } from './files.service';
import { FileFilterDto } from './dto/file-filter.dto';

@Roles(UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN, UserRole.DEPARTMENT_MEMBER)
@Controller('requests/:requestId/files')
export class RequestFilesController {
  constructor(private readonly filesService: FilesService) {}

  @Post()
  @UseInterceptors(FileInterceptor('file'))
  upload(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('requestId') requestId: string,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException({ code: 'FILE_REQUIRED', message: 'A file is required' });
    return this.filesService.uploadForRequest(actor, requestId, file);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN, UserRole.DEPARTMENT_MEMBER, UserRole.VIEWER)
  @Get()
  findAll(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('requestId') requestId: string,
    @Query() query: FileFilterDto,
  ) {
    return this.filesService.findAllForRequest(actor, requestId, query);
  }
}
