import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { UserRole } from '@erd-task/shared';
import { PrismaService } from '../common/prisma/prisma.service';
import { buildPaginationMeta } from '../common/dto/pagination-query.dto';
import { resolveActingCompanyId } from '../common/utils/tenant-scope.util';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { ListUsersQueryDto } from './dto/list-users-query.dto';

const PUBLIC_USER_FIELDS = {
  id: true,
  email: true,
  fullName: true,
  role: true,
  companyId: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async create(actor: AuthenticatedUser, dto: CreateUserDto) {
    if (dto.role === UserRole.SUPER_ADMIN) {
      // A SUPER_ADMIN account isn't a member of any tenant — only another
      // SUPER_ADMIN can mint one, and it never carries a companyId.
      if (actor.role !== UserRole.SUPER_ADMIN) {
        throw new ForbiddenException('Only SUPER_ADMIN can create another SUPER_ADMIN');
      }
      return this.createUserRow(dto, null);
    }

    const companyId = resolveActingCompanyId(actor, dto.companyId);
    const company = await this.prisma.company.findFirst({ where: { id: companyId, deletedAt: null } });
    if (!company) {
      throw new NotFoundException({ code: 'COMPANY_NOT_FOUND', message: 'Company not found' });
    }

    const activeCount = await this.prisma.user.count({
      where: { companyId, isActive: true, deletedAt: null },
    });
    if (company.maxUsers != null && activeCount >= company.maxUsers) {
      throw new ConflictException({
        code: 'USER_QUOTA_EXCEEDED',
        message: `Company has reached its user limit (${company.maxUsers})`,
      });
    }

    return this.createUserRow(dto, companyId);
  }

  private async createUserRow(dto: Omit<CreateUserDto, 'companyId'>, companyId: string | null) {
    const passwordHash = await argon2.hash(dto.password);
    try {
      return await this.prisma.user.create({
        data: {
          email: dto.email,
          passwordHash,
          fullName: dto.fullName,
          role: dto.role,
          companyId,
        },
        select: PUBLIC_USER_FIELDS,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({ code: 'EMAIL_TAKEN', message: 'Email already in use' });
      }
      throw error;
    }
  }

  async findAll(actor: AuthenticatedUser, query: ListUsersQueryDto) {
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      ...(actor.role === UserRole.SUPER_ADMIN && query.companyId ? { companyId: query.companyId } : {}),
      ...(query.role ? { role: query.role } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: PUBLIC_USER_FIELDS,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items, meta: buildPaginationMeta(query.page, query.limit, total) };
  }

  async findOne(id: string) {
    // Tenant scoping for non-SUPER_ADMIN callers comes from the Prisma
    // middleware (layer 2) — see departments.service.ts for the same
    // pattern.
    const user = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      select: PUBLIC_USER_FIELDS,
    });
    if (!user) throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    return user;
  }

  async update(id: string, dto: UpdateUserDto) {
    await this.findOne(id);

    // Disabling an account must kill its live sessions immediately, not
    // just block future logins — bump tokenVersion (invalidates issued
    // access tokens) and revoke any live refresh tokens, per
    // docs/AUTH_RBAC_TENANT_STRATEGY.md §1.
    if (dto.isActive === false) {
      const [user] = await this.prisma.$transaction([
        this.prisma.user.update({
          where: { id },
          data: { ...dto, tokenVersion: { increment: 1 } },
          select: PUBLIC_USER_FIELDS,
        }),
        this.prisma.refreshToken.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        }),
      ]);
      return user;
    }

    return this.prisma.user.update({ where: { id }, data: dto, select: PUBLIC_USER_FIELDS });
  }
}
