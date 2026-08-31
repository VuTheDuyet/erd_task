import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MessageType, NotificationType, Prisma } from '@prisma/client';
import { UserRole } from '@erd-task/shared';
import { PrismaService } from '../common/prisma/prisma.service';
import { buildPaginationMeta } from '../common/dto/pagination-query.dto';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { RequestsService } from '../requests/requests.service';
import { canParticipateInRequest } from '../requests/request-participation.util';
import { NotificationsService } from '../notifications/notifications.service';
import { IStorageService, STORAGE_SERVICE } from '../files/storage/storage.interface';
import { buildStorageKey } from '../files/storage/storage-key.util';
import { isAllowedMimeType, parseAllowedMimeTypes } from '../files/storage/mime-whitelist.util';
import { CreateMessageDto } from './dto/create-message.dto';
import { MessageFilterDto } from './dto/message-filter.dto';

const MESSAGE_INCLUDE = {
  sender: { select: { id: true, email: true, fullName: true } },
  files: {
    where: { deletedAt: null },
    select: { id: true, originalName: true, mimeType: true, size: true, createdAt: true },
  },
} satisfies Prisma.MessageInclude;

@Injectable()
export class MessagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly requestsService: RequestsService,
    private readonly notificationsService: NotificationsService,
    private readonly config: ConfigService,
    @Inject(STORAGE_SERVICE) private readonly storage: IStorageService,
  ) {}

  async create(
    actor: AuthenticatedUser,
    requestId: string,
    dto: CreateMessageDto,
    files: Express.Multer.File[],
  ) {
    const request = await this.requestsService.findOne(actor, requestId);
    if (!canParticipateInRequest(actor, request)) {
      throw new ForbiddenException('Only the requester, the assignee, or an admin can send messages here');
    }

    if (dto.parentId) {
      const parent = await this.prisma.message.findFirst({
        where: { id: dto.parentId, requestId, deletedAt: null },
      });
      if (!parent) {
        throw new NotFoundException({ code: 'PARENT_MESSAGE_NOT_FOUND', message: 'Parent message not found' });
      }
    }

    const hasContent = Boolean(dto.content?.trim());
    if (!hasContent && files.length === 0) {
      throw new BadRequestException({
        code: 'EMPTY_MESSAGE',
        message: 'A message needs content, at least one file, or both',
      });
    }

    const mentionedUserIds = [...new Set(dto.mentionedUserIds ?? [])].filter((id) => id !== actor.id);
    if (mentionedUserIds.length > 0) {
      // Every mentioned id must resolve to a real user in the same
      // tenant — never trust ids blindly, same anti-IDOR posture as
      // everywhere else.
      const validUsers = await this.prisma.user.findMany({
        where: { id: { in: mentionedUserIds }, companyId: request.companyId, deletedAt: null },
        select: { id: true },
      });
      if (validUsers.length !== mentionedUserIds.length) {
        throw new NotFoundException({
          code: 'MENTIONED_USER_NOT_FOUND',
          message: 'One or more mentioned users were not found in this company',
        });
      }
    }

    const allowed = parseAllowedMimeTypes(
      this.config.get<string>('STORAGE_ALLOWED_MIME_TYPES') ?? '',
    );
    for (const file of files) {
      if (!isAllowedMimeType(file.mimetype, allowed)) {
        throw new UnsupportedMediaTypeException({
          code: 'UNSUPPORTED_FILE_TYPE',
          message: `File type "${file.mimetype}" is not allowed`,
        });
      }
    }

    // Upload to storage before touching the DB — a failed upload should
    // never leave a File row pointing at nothing (see Phase 4 plan).
    const uploaded = await Promise.all(
      files.map(async (file) => {
        const storageKey = buildStorageKey(request.companyId, requestId, file.originalname);
        await this.storage.uploadFile(file, storageKey);
        return { file, storageKey };
      }),
    );

    const type = dto.type ?? (uploaded.length > 0 && !hasContent ? MessageType.FILE : MessageType.TEXT);

    const message = await this.prisma.$transaction(async (tx) => {
      const created = await tx.message.create({
        data: {
          requestId,
          senderId: actor.id,
          content: dto.content,
          type,
          parentId: dto.parentId,
        },
      });
      for (const { file, storageKey } of uploaded) {
        await tx.file.create({
          data: {
            companyId: request.companyId,
            requestId,
            messageId: created.id,
            originalName: file.originalname,
            mimeType: file.mimetype,
            size: file.size,
            storageKey,
            uploadedById: actor.id,
          },
        });
      }
      for (const mentionedUserId of mentionedUserIds) {
        await tx.messageMention.create({
          data: { messageId: created.id, mentionedUserId },
        });
      }
      return created;
    });

    const result = await this.findOne(actor, requestId, message.id);
    await this.notifyNewMessage(request, actor, result.content ?? '(file attachment)');
    await this.notifyMentions(request, actor, mentionedUserIds, result.content ?? '');
    return result;
  }

  async findAll(actor: AuthenticatedUser, requestId: string, query: MessageFilterDto) {
    await this.requestsService.findOne(actor, requestId);

    const where: Prisma.MessageWhereInput = {
      requestId,
      deletedAt: null,
      ...(query.parentId ? { parentId: query.parentId } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.message.findMany({
        where,
        include: MESSAGE_INCLUDE,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.message.count({ where }),
    ]);
    return { items, meta: buildPaginationMeta(query.page, query.limit, total) };
  }

  async findOne(actor: AuthenticatedUser, requestId: string, messageId: string) {
    await this.requestsService.findOne(actor, requestId);

    const message = await this.prisma.message.findFirst({
      where: { id: messageId, requestId, deletedAt: null },
      include: MESSAGE_INCLUDE,
    });
    if (!message) {
      throw new NotFoundException({ code: 'MESSAGE_NOT_FOUND', message: 'Message not found' });
    }
    return message;
  }

  async remove(actor: AuthenticatedUser, messageId: string) {
    const message = await this.prisma.message.findFirst({ where: { id: messageId, deletedAt: null } });
    if (!message) {
      throw new NotFoundException({ code: 'MESSAGE_NOT_FOUND', message: 'Message not found' });
    }
    // Tenant + visibility: a message has no companyId of its own, so this
    // is what stands in for the Prisma middleware here — same as every
    // other cross-model lookup in this service.
    await this.requestsService.findOne(actor, message.requestId);

    const isSender = message.senderId === actor.id;
    const isAdmin = actor.role === UserRole.COMPANY_ADMIN || actor.role === UserRole.SUPER_ADMIN;
    if (!isSender && !isAdmin) {
      throw new ForbiddenException('Only the sender or a company admin can delete this message');
    }

    await this.prisma.message.update({ where: { id: messageId }, data: { deletedAt: new Date() } });
    return { deleted: true };
  }

  private async notifyNewMessage(
    request: Awaited<ReturnType<RequestsService['findOne']>>,
    actor: AuthenticatedUser,
    contentPreview: string,
  ) {
    const assigneeId = request.assignments[0]?.userId;
    await this.notificationsService.notifyMany([request.requesterId, assigneeId], actor.id, {
      companyId: request.companyId,
      type: NotificationType.NEW_MESSAGE,
      title: 'New message',
      content: `${actor.email} wrote on "${request.title}"`,
      data: { requestId: request.id },
      emailData: {
        senderName: actor.email,
        requestTitle: request.title,
        requestId: request.id,
        contentPreview: contentPreview.slice(0, 200),
      },
    });
  }

  private async notifyMentions(
    request: Awaited<ReturnType<RequestsService['findOne']>>,
    actor: AuthenticatedUser,
    mentionedUserIds: string[],
    contentPreview: string,
  ) {
    if (mentionedUserIds.length === 0) return;
    await this.notificationsService.notifyMany(mentionedUserIds, actor.id, {
      companyId: request.companyId,
      type: NotificationType.MENTION,
      title: 'You were mentioned',
      content: `${actor.email} mentioned you on "${request.title}"`,
      data: { requestId: request.id },
      emailData: {
        senderName: actor.email,
        requestTitle: request.title,
        requestId: request.id,
        contentPreview: contentPreview.slice(0, 200),
      },
    });
  }
}
