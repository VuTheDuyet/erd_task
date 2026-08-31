import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { NotificationType, Prisma } from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service';
import { buildPaginationMeta } from '../common/dto/pagination-query.dto';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { QUEUE_SERVICE, QUEUE_NAMES, IQueueService } from '../queue/queue.interface';
import { EMAIL_SERVICE, IEmailService } from '../email/email.interface';
import { notificationTypeToTemplate } from './notification-template.util';
import { NotificationFilterDto } from './dto/notification-filter.dto';

export interface NotifyInput {
  userId: string;
  companyId: string | null;
  type: NotificationType;
  title: string;
  content: string;
  data: Record<string, unknown>;
  /** Template data for the paired email — defaults to `data` if omitted. */
  emailData?: Record<string, unknown>;
}

interface DeliverJobData {
  notificationId: string;
}

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(QUEUE_SERVICE) private readonly queue: IQueueService,
    @Inject(EMAIL_SERVICE) private readonly email: IEmailService,
  ) {
    this.queue.registerProcessor<DeliverJobData>(QUEUE_NAMES.NOTIFICATION, 'deliver', (data) =>
      this.deliver(data),
    );
  }

  // Writes the in-app row synchronously (so it's immediately visible via
  // GET /notifications) and queues the email half — see the Phase 5 plan
  // for why those are split.
  async create(input: NotifyInput) {
    const notification = await this.prisma.notification.create({
      data: {
        userId: input.userId,
        companyId: input.companyId,
        type: input.type,
        title: input.title,
        content: input.content,
        data: (input.emailData
          ? { ...input.data, __emailData: input.emailData }
          : input.data) as Prisma.InputJsonValue,
      },
    });
    await this.queue.add<DeliverJobData>(QUEUE_NAMES.NOTIFICATION, 'deliver', {
      notificationId: notification.id,
    });
    return notification;
  }

  // Same event, several recipients — dedupes and never notifies the actor
  // who triggered the event about their own action.
  async notifyMany(
    recipientIds: Array<string | null | undefined>,
    excludeUserId: string,
    base: Omit<NotifyInput, 'userId'>,
  ) {
    const unique = [...new Set(recipientIds.filter((id): id is string => Boolean(id)))].filter(
      (id) => id !== excludeUserId,
    );
    await Promise.all(unique.map((userId) => this.create({ ...base, userId })));
  }

  async findAll(actor: AuthenticatedUser, query: NotificationFilterDto) {
    const where: Prisma.NotificationWhereInput = {
      userId: actor.id,
      ...(query.isRead !== undefined ? { isRead: query.isRead } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.notification.count({ where }),
    ]);
    return { items, meta: buildPaginationMeta(query.page, query.limit, total) };
  }

  async markAsRead(actor: AuthenticatedUser, id: string) {
    // Own-resource lookup baked into the WHERE, never a bare findById —
    // same anti-IDOR pattern as everywhere else. A notification that
    // exists but belongs to someone else reads as 404, not 403.
    const notification = await this.prisma.notification.findFirst({
      where: { id, userId: actor.id },
    });
    if (!notification) {
      throw new NotFoundException({ code: 'NOTIFICATION_NOT_FOUND', message: 'Notification not found' });
    }
    return this.prisma.notification.update({
      where: { id },
      data: { isRead: true, readAt: new Date() },
    });
  }

  async markAllAsRead(actor: AuthenticatedUser) {
    const result = await this.prisma.notification.updateMany({
      where: { userId: actor.id, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return { updated: result.count };
  }

  private async deliver({ notificationId }: DeliverJobData): Promise<void> {
    const notification = await this.prisma.notification.findFirst({
      where: { id: notificationId },
      include: { user: { select: { email: true, fullName: true } } },
    });
    if (!notification) return;

    const template = notificationTypeToTemplate(notification.type);
    if (!template) return;

    const payload = notification.data as Record<string, unknown>;
    const emailData = (payload.__emailData as Record<string, unknown>) ?? payload;

    await this.email.sendEmail({
      to: notification.user.email,
      subject: notification.title,
      template,
      data: emailData,
    });

    await this.prisma.notification.update({
      where: { id: notificationId },
      data: { sentAt: new Date(), deliveredAt: new Date() },
    });
  }
}
