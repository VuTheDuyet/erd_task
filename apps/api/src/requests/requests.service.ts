import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ProcessingStatus, Request as RequestModel, RequestStatus, StatusHistoryType } from '@prisma/client';
import { UserRole } from '@erd-task/shared';
import { PrismaService } from '../common/prisma/prisma.service';
import { buildPaginationMeta } from '../common/dto/pagination-query.dto';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import {
  assertValidProcessingStatusTransition,
  assertValidRequestStatusTransition,
  isTerminalProcessingStatus,
} from './request-transitions';
import { CreateRequestDto } from './dto/create-request.dto';
import { UpdateRequestDto } from './dto/update-request.dto';
import { ListRequestsQueryDto } from './dto/list-requests-query.dto';
import { RequestActionDto } from './dto/request-action.dto';
import { ChangeProcessingStatusDto } from './dto/change-processing-status.dto';
import { ReassignRequestDto } from './dto/reassign-request.dto';

const REQUEST_INCLUDE = {
  requester: { select: { id: true, email: true, fullName: true } },
  department: { select: { id: true, name: true } },
  assignments: {
    where: { unassignedAt: null },
    include: { user: { select: { id: true, email: true, fullName: true } } },
  },
} satisfies Prisma.RequestInclude;

const DELETABLE_STATUSES: RequestStatus[] = [
  RequestStatus.DRAFT,
  RequestStatus.CANCELLED,
  RequestStatus.CLOSED,
];

@Injectable()
export class RequestsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(actor: AuthenticatedUser, dto: CreateRequestDto) {
    // Tenant scoping for this lookup comes from the Prisma middleware (a
    // non-SUPER_ADMIN caller can never resolve a department outside their
    // own company here), so "target department not found" already covers
    // the cross-tenant case — no separate check needed.
    const department = await this.prisma.department.findFirst({
      where: { id: dto.departmentId, deletedAt: null },
    });
    if (!department) {
      throw new NotFoundException({ code: 'DEPARTMENT_NOT_FOUND', message: 'Department not found' });
    }

    return this.prisma.request.create({
      data: {
        companyId: department.companyId,
        departmentId: department.id,
        requesterId: actor.id,
        title: dto.title,
        description: dto.description,
        priority: dto.priority,
        deadline: dto.deadline ? new Date(dto.deadline) : undefined,
      },
      include: REQUEST_INCLUDE,
    });
  }

  async findAll(actor: AuthenticatedUser, query: ListRequestsQueryDto) {
    const visibility = await this.getVisibilityWhere(actor);
    const where: Prisma.RequestWhereInput = {
      deletedAt: null,
      ...visibility,
      ...(query.status ? { requestStatus: query.status } : {}),
      ...(query.processingStatus ? { processingStatus: query.processingStatus } : {}),
      ...(query.departmentId ? { departmentId: query.departmentId } : {}),
      ...(query.assigneeId
        ? { assignments: { some: { userId: query.assigneeId, unassignedAt: null } } }
        : {}),
      ...(query.mine ? { requesterId: actor.id } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.request.findMany({
        where,
        include: REQUEST_INCLUDE,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.request.count({ where }),
    ]);
    return { items, meta: buildPaginationMeta(query.page, query.limit, total) };
  }

  async findOne(actor: AuthenticatedUser, id: string) {
    const visibility = await this.getVisibilityWhere(actor);
    const request = await this.prisma.request.findFirst({
      where: { id, deletedAt: null, ...visibility },
      include: REQUEST_INCLUDE,
    });
    if (!request) {
      throw new NotFoundException({ code: 'REQUEST_NOT_FOUND', message: 'Request not found' });
    }
    return request;
  }

  async update(actor: AuthenticatedUser, id: string, dto: UpdateRequestDto) {
    const request = await this.findOne(actor, id);
    this.assertOwnerOrAdmin(actor, request, 'edit this request');
    if (request.requestStatus !== RequestStatus.DRAFT) {
      throw new ConflictException({
        code: 'REQUEST_NOT_DRAFT',
        message: 'Only a DRAFT request can be edited',
      });
    }

    let departmentId = request.departmentId;
    if (dto.departmentId && dto.departmentId !== request.departmentId) {
      // Explicit companyId check (defense in depth, mirrors create()'s
      // implicit one via the middleware) — an admin editing a DRAFT can't
      // retarget it to another tenant's department.
      const department = await this.prisma.department.findFirst({
        where: { id: dto.departmentId, companyId: request.companyId, deletedAt: null },
      });
      if (!department) {
        throw new NotFoundException({ code: 'DEPARTMENT_NOT_FOUND', message: 'Department not found' });
      }
      departmentId = department.id;
    }

    return this.prisma.request.update({
      where: { id },
      data: {
        title: dto.title,
        description: dto.description,
        priority: dto.priority,
        deadline: dto.deadline ? new Date(dto.deadline) : undefined,
        departmentId,
      },
      include: REQUEST_INCLUDE,
    });
  }

  async remove(actor: AuthenticatedUser, id: string) {
    const request = await this.findOne(actor, id);
    this.assertOwnerOrAdmin(actor, request, 'delete this request');
    if (!DELETABLE_STATUSES.includes(request.requestStatus)) {
      throw new ConflictException({
        code: 'REQUEST_NOT_DELETABLE',
        message: 'Only a DRAFT, CANCELLED, or CLOSED request can be deleted',
      });
    }
    await this.prisma.request.update({ where: { id }, data: { deletedAt: new Date() } });
    return { deleted: true };
  }

  async submit(actor: AuthenticatedUser, id: string, dto: RequestActionDto) {
    const request = await this.findOne(actor, id);
    this.assertOwnerOrAdmin(actor, request, 'submit this request');
    assertValidRequestStatusTransition(request.requestStatus, RequestStatus.SUBMITTED);

    await this.prisma.$transaction([
      this.prisma.request.update({
        where: { id },
        data: { requestStatus: RequestStatus.SUBMITTED, processingStatus: ProcessingStatus.NOT_RECEIVED },
      }),
      this.recordHistory(id, StatusHistoryType.REQUEST_STATUS, request.requestStatus, RequestStatus.SUBMITTED, actor.id, dto.note),
      this.recordHistory(id, StatusHistoryType.PROCESSING_STATUS, null, ProcessingStatus.NOT_RECEIVED, actor.id, 'Set automatically on submit'),
    ]);
    return this.findOne(actor, id);
  }

  async cancel(actor: AuthenticatedUser, id: string, dto: RequestActionDto) {
    const request = await this.findOne(actor, id);
    this.assertOwnerOrAdmin(actor, request, 'cancel this request');
    assertValidRequestStatusTransition(request.requestStatus, RequestStatus.CANCELLED);

    if (request.requestStatus === RequestStatus.SUBMITTED && request.processingStatus !== ProcessingStatus.NOT_RECEIVED) {
      throw new ConflictException({
        code: 'ALREADY_RECEIVED',
        message: 'Cannot cancel — the department has already received this request',
      });
    }

    await this.prisma.$transaction([
      this.prisma.request.update({ where: { id }, data: { requestStatus: RequestStatus.CANCELLED } }),
      this.recordHistory(id, StatusHistoryType.REQUEST_STATUS, request.requestStatus, RequestStatus.CANCELLED, actor.id, dto.note),
    ]);
    return this.findOne(actor, id);
  }

  async close(actor: AuthenticatedUser, id: string, dto: RequestActionDto) {
    const request = await this.findOne(actor, id);
    this.assertOwnerOrAdmin(actor, request, 'close this request');
    assertValidRequestStatusTransition(request.requestStatus, RequestStatus.CLOSED);

    if (!request.processingStatus || !isTerminalProcessingStatus(request.processingStatus)) {
      throw new ConflictException({
        code: 'PROCESSING_NOT_FINISHED',
        message: 'Processing must be COMPLETED or CANCELLED_BY_HANDLER before closing',
      });
    }

    await this.prisma.$transaction([
      this.prisma.request.update({ where: { id }, data: { requestStatus: RequestStatus.CLOSED } }),
      this.recordHistory(id, StatusHistoryType.REQUEST_STATUS, request.requestStatus, RequestStatus.CLOSED, actor.id, dto.note),
    ]);
    return this.findOne(actor, id);
  }

  // "Nhận nhiệm vụ" — the one processing-status change that both creates
  // the main assignment and doesn't require already being the assignee
  // (nobody is, yet).
  async claim(actor: AuthenticatedUser, id: string) {
    const request = await this.findOne(actor, id);
    await this.assertCanClaim(actor, request);
    assertValidProcessingStatusTransition(request.processingStatus, ProcessingStatus.RECEIVED);

    const now = new Date();
    await this.prisma.$transaction([
      // Defensive: closes any stray active assignment so the "one active
      // main assignee" invariant holds even if this is somehow re-claimed.
      this.prisma.requestAssignment.updateMany({
        where: { requestId: id, unassignedAt: null },
        data: { unassignedAt: now },
      }),
      this.prisma.requestAssignment.create({
        data: { requestId: id, userId: actor.id, isMainAssignee: true },
      }),
      this.prisma.request.update({
        where: { id },
        data: { processingStatus: ProcessingStatus.RECEIVED, receivedAt: now },
      }),
      this.recordHistory(id, StatusHistoryType.PROCESSING_STATUS, request.processingStatus, ProcessingStatus.RECEIVED, actor.id, 'Claimed'),
    ]);
    return this.findOne(actor, id);
  }

  async changeProcessingStatus(actor: AuthenticatedUser, id: string, dto: ChangeProcessingStatusDto) {
    const request = await this.findOne(actor, id);
    if (request.processingStatus === ProcessingStatus.NOT_RECEIVED) {
      throw new ConflictException({
        code: 'USE_CLAIM_ENDPOINT',
        message: 'Use POST /requests/:id/claim to move a NOT_RECEIVED request to RECEIVED',
      });
    }
    await this.assertIsMainAssigneeOrAdmin(actor, id, 'change the processing status');
    assertValidProcessingStatusTransition(request.processingStatus, dto.status);

    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.request.update({
        where: { id },
        data: {
          processingStatus: dto.status,
          completedAt: dto.status === ProcessingStatus.COMPLETED ? now : undefined,
        },
      }),
      this.recordHistory(id, StatusHistoryType.PROCESSING_STATUS, request.processingStatus, dto.status, actor.id, dto.note),
    ]);
    return this.findOne(actor, id);
  }

  async reassign(actor: AuthenticatedUser, id: string, dto: ReassignRequestDto) {
    const request = await this.findOne(actor, id);
    await this.assertIsMainAssigneeOrAdmin(actor, id, 'reassign this request');

    if (!request.processingStatus || request.processingStatus === ProcessingStatus.NOT_RECEIVED || isTerminalProcessingStatus(request.processingStatus)) {
      throw new ConflictException({
        code: 'CANNOT_REASSIGN',
        message: 'The request must be actively being processed (RECEIVED, IN_PROGRESS, or WAITING_FOR_CLIENT) to reassign',
      });
    }

    // Same eligibility as claiming: an active, canReceive member of the
    // request's own department — reassignment never crosses departments.
    const targetMembership = await this.prisma.departmentMember.findFirst({
      where: { departmentId: request.departmentId, userId: dto.userId, canReceive: true },
    });
    if (!targetMembership) {
      throw new NotFoundException({
        code: 'USER_NOT_ELIGIBLE',
        message: 'Target user is not an eligible member of this department',
      });
    }

    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.requestAssignment.updateMany({
        where: { requestId: id, unassignedAt: null },
        data: { unassignedAt: now },
      }),
      this.prisma.requestAssignment.create({
        data: { requestId: id, userId: dto.userId, isMainAssignee: true },
      }),
    ]);
    return this.findOne(actor, id);
  }

  private recordHistory(
    requestId: string,
    statusType: StatusHistoryType,
    oldStatus: string | null,
    newStatus: string,
    changedById: string,
    note?: string,
  ) {
    return this.prisma.requestStatusHistory.create({
      data: { requestId, statusType, oldStatus, newStatus, changedById, note },
    });
  }

  private assertOwnerOrAdmin(actor: AuthenticatedUser, request: RequestModel, action: string) {
    const isOwner = request.requesterId === actor.id;
    const isAdmin = actor.role === UserRole.COMPANY_ADMIN || actor.role === UserRole.SUPER_ADMIN;
    if (!isOwner && !isAdmin) {
      throw new ForbiddenException(`Only the requester or a company admin can ${action}`);
    }
  }

  private async assertCanClaim(actor: AuthenticatedUser, request: RequestModel) {
    if (actor.role === UserRole.SUPER_ADMIN || actor.role === UserRole.COMPANY_ADMIN) return;
    if (actor.role === UserRole.DEPARTMENT_MEMBER) {
      const membership = await this.prisma.departmentMember.findFirst({
        where: { departmentId: request.departmentId, userId: actor.id, canReceive: true },
      });
      if (membership) return;
    }
    throw new ForbiddenException('You are not eligible to claim this request');
  }

  private async assertIsMainAssigneeOrAdmin(actor: AuthenticatedUser, requestId: string, action: string) {
    if (actor.role === UserRole.SUPER_ADMIN || actor.role === UserRole.COMPANY_ADMIN) return;
    const activeAssignment = await this.prisma.requestAssignment.findFirst({
      where: { requestId, userId: actor.id, isMainAssignee: true, unassignedAt: null },
    });
    if (!activeAssignment) {
      throw new ForbiddenException(`Only the current assignee or a company admin can ${action}`);
    }
  }

  // Narrows visibility beyond the tenant scoping the Prisma middleware
  // already applies (docs/AUTH_RBAC_TENANT_STRATEGY.md §4 layer 2) — this
  // is the department/assignee/requester dimension from the Phase 3 RBAC
  // table, which the middleware has no notion of.
  private async getVisibilityWhere(actor: AuthenticatedUser): Promise<Prisma.RequestWhereInput> {
    if (actor.role === UserRole.SUPER_ADMIN || actor.role === UserRole.COMPANY_ADMIN) {
      return {};
    }

    const memberships = await this.prisma.departmentMember.findMany({
      where: { userId: actor.id },
      select: { departmentId: true },
    });
    const departmentIds = memberships.map((m) => m.departmentId);

    const or: Prisma.RequestWhereInput[] = [
      { requesterId: actor.id },
      ...(departmentIds.length ? [{ departmentId: { in: departmentIds } }] : []),
    ];
    if (actor.role === UserRole.DEPARTMENT_MEMBER) {
      or.push({ assignments: { some: { userId: actor.id } } });
    }
    return { OR: or };
  }
}
