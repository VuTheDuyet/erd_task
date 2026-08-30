import { Controller, Delete, ForbiddenException, Get, Param, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { UserRole } from '@erd-task/shared';
import { Roles } from '../common/decorators/roles.decorator';
import { Public } from '../common/decorators/public.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { FilesService } from './files.service';
import { LocalDiskStorageService } from './storage/local-disk-storage.service';

@Controller('files')
export class FilesController {
  constructor(
    private readonly filesService: FilesService,
    private readonly localStorage: LocalDiskStorageService,
  ) {}

  @Roles(UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN, UserRole.DEPARTMENT_MEMBER, UserRole.VIEWER)
  @Get(':id/download')
  getDownloadUrl(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.filesService.getSignedDownloadUrl(actor, id);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN, UserRole.DEPARTMENT_MEMBER)
  @Delete(':id')
  remove(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.filesService.remove(actor, id);
  }

  // Backs the signed URLs LocalDiskStorageService issues. @Public()
  // because the URL itself — verified below — is the credential, exactly
  // like a real presigned S3/MinIO URL; no Bearer token is expected here.
  // Bypasses the global ResponseInterceptor by taking over the response
  // via @Res() without passthrough — this streams raw bytes, not the
  // {success, data} JSON envelope.
  @Public()
  @Get('raw')
  async raw(
    @Query('key') key: string,
    @Query('expires') expires: string,
    @Query('sig') sig: string,
    @Res() res: Response,
  ) {
    const storageKey = this.localStorage.verifySignedRequest(key, Number(expires), sig);
    if (!storageKey) {
      throw new ForbiddenException('Invalid or expired download link');
    }
    const buffer = await this.localStorage.downloadFile(storageKey);
    res.set({ 'Content-Type': 'application/octet-stream' });
    res.send(buffer);
  }
}
