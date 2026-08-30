import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UserRole } from '@erd-task/shared';
import { PrismaService } from '../common/prisma/prisma.service';
import { buildPaginationMeta } from '../common/dto/pagination-query.dto';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { RequestsService } from '../requests/requests.service';
import { canParticipateInRequest } from '../requests/request-participation.util';
import { IStorageService, STORAGE_SERVICE } from './storage/storage.interface';
import { buildStorageKey } from './storage/storage-key.util';
import { isAllowedMimeType, parseAllowedMimeTypes } from './storage/mime-whitelist.util';
import { FileFilterDto } from './dto/file-filter.dto';

const SIGNED_URL_EXPIRES_SECONDS_DEFAULT = 3600;

@Injectable()
export class FilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly requestsService: RequestsService,
    private readonly config: ConfigService,
    @Inject(STORAGE_SERVICE) private readonly storage: IStorageService,
  ) {}

  async uploadForRequest(actor: AuthenticatedUser, requestId: string, file: Express.Multer.File) {
    const request = await this.requestsService.findOne(actor, requestId);
    if (!canParticipateInRequest(actor, request)) {
      throw new ForbiddenException('Only the requester, the assignee, or an admin can attach files here');
    }
    return this.storeFile(actor, request.companyId, requestId, null, file);
  }

  async uploadForMessage(actor: AuthenticatedUser, messageId: string, file: Express.Multer.File) {
    const message = await this.prisma.message.findFirst({ where: { id: messageId, deletedAt: null } });
    if (!message) {
      throw new NotFoundException({ code: 'MESSAGE_NOT_FOUND', message: 'Message not found' });
    }
    const request = await this.requestsService.findOne(actor, message.requestId);
    if (!canParticipateInRequest(actor, request)) {
      throw new ForbiddenException('Only the requester, the assignee, or an admin can attach files here');
    }
    return this.storeFile(actor, request.companyId, message.requestId, messageId, file);
  }

  async findAllForRequest(actor: AuthenticatedUser, requestId: string, query: FileFilterDto) {
    await this.requestsService.findOne(actor, requestId);

    const where = { requestId, deletedAt: null };
    const [items, total] = await Promise.all([
      this.prisma.file.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.file.count({ where }),
    ]);
    return { items, meta: buildPaginationMeta(query.page, query.limit, total) };
  }

  async getSignedDownloadUrl(actor: AuthenticatedUser, fileId: string) {
    const { file } = await this.getAccessibleFile(actor, fileId);
    const expiresIn = Number(
      this.config.get<string>('FILE_SIGNED_URL_EXPIRES_IN_SECONDS') ?? SIGNED_URL_EXPIRES_SECONDS_DEFAULT,
    );
    const url = await this.storage.getSignedUrl(file.storageKey, expiresIn);
    return { url, expiresIn, fileName: file.originalName, mimeType: file.mimeType };
  }

  async remove(actor: AuthenticatedUser, fileId: string) {
    const { file } = await this.getAccessibleFile(actor, fileId);
    const isUploader = file.uploadedById === actor.id;
    const isAdmin = actor.role === UserRole.COMPANY_ADMIN || actor.role === UserRole.SUPER_ADMIN;
    if (!isUploader && !isAdmin) {
      throw new ForbiddenException('Only the uploader or a company admin can delete this file');
    }
    await this.prisma.file.update({ where: { id: fileId }, data: { deletedAt: new Date() } });
    return { deleted: true };
  }

  private async storeFile(
    actor: AuthenticatedUser,
    companyId: string,
    requestId: string,
    messageId: string | null,
    file: Express.Multer.File,
  ) {
    const allowed = parseAllowedMimeTypes(this.config.get<string>('STORAGE_ALLOWED_MIME_TYPES') ?? '');
    if (!isAllowedMimeType(file.mimetype, allowed)) {
      throw new UnsupportedMediaTypeException({
        code: 'UNSUPPORTED_FILE_TYPE',
        message: `File type "${file.mimetype}" is not allowed`,
      });
    }

    const storageKey = buildStorageKey(companyId, requestId, file.originalname);
    await this.storage.uploadFile(file, storageKey);

    return this.prisma.file.create({
      data: {
        companyId,
        requestId,
        messageId,
        originalName: file.originalname,
        mimeType: file.mimetype,
        size: file.size,
        storageKey,
        uploadedById: actor.id,
      },
    });
  }

  // Files don't carry visibility rules of their own — they inherit the
  // parent request's (department/assignee/requester), same reasoning as
  // MessagesService.remove(). requestId is always set on every File this
  // system creates (see storeFile above), so there's no null-requestId
  // branch to handle.
  private async getAccessibleFile(actor: AuthenticatedUser, fileId: string) {
    const file = await this.prisma.file.findFirst({ where: { id: fileId, deletedAt: null } });
    if (!file) {
      throw new NotFoundException({ code: 'FILE_NOT_FOUND', message: 'File not found' });
    }
    const request = await this.requestsService.findOne(actor, file.requestId as string);
    return { file, request };
  }
}
