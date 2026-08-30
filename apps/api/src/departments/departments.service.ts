import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { UserRole } from '@erd-task/shared';
import { PrismaService } from '../common/prisma/prisma.service';
import { buildPaginationMeta } from '../common/dto/pagination-query.dto';
import { resolveActingCompanyId } from '../common/utils/tenant-scope.util';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { CreateDepartmentDto } from './dto/create-department.dto';
import { UpdateDepartmentDto } from './dto/update-department.dto';
import { ListDepartmentsQueryDto } from './dto/list-departments-query.dto';
import { AddDepartmentMemberDto } from './dto/add-department-member.dto';

@Injectable()
export class DepartmentsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(actor: AuthenticatedUser, dto: CreateDepartmentDto) {
    const companyId = resolveActingCompanyId(actor, dto.companyId);

    const company = await this.prisma.company.findFirst({ where: { id: companyId, deletedAt: null } });
    if (!company) {
      throw new NotFoundException({ code: 'COMPANY_NOT_FOUND', message: 'Company not found' });
    }

    return this.prisma.department.create({
      data: { name: dto.name, description: dto.description, companyId },
    });
  }

  async findAll(actor: AuthenticatedUser, query: ListDepartmentsQueryDto) {
    // For SUPER_ADMIN the tenant middleware doesn't scope this query at
    // all (that's the deliberate bypass) — an explicit companyId filter is
    // applied here only when they asked for one; otherwise they see every
    // tenant's departments, which is the intended "manage all tenants" view.
    const where = {
      deletedAt: null,
      ...(actor.role === UserRole.SUPER_ADMIN && query.companyId ? { companyId: query.companyId } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.department.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.department.count({ where }),
    ]);
    return { items, meta: buildPaginationMeta(query.page, query.limit, total) };
  }

  async findOne(id: string) {
    // No manual companyId filter needed here: the Prisma tenant middleware
    // already injects it for any non-SUPER_ADMIN caller (layer 2), so a
    // cross-tenant id simply matches nothing and falls through to 404.
    const department = await this.prisma.department.findFirst({ where: { id, deletedAt: null } });
    if (!department) {
      throw new NotFoundException({ code: 'DEPARTMENT_NOT_FOUND', message: 'Department not found' });
    }
    return department;
  }

  async update(id: string, dto: UpdateDepartmentDto) {
    await this.findOne(id);
    return this.prisma.department.update({ where: { id }, data: dto });
  }

  async remove(id: string) {
    await this.findOne(id);
    await this.prisma.department.update({ where: { id }, data: { deletedAt: new Date() } });
    return { deleted: true };
  }

  async listMembers(departmentId: string) {
    await this.findOne(departmentId);
    return this.prisma.departmentMember.findMany({
      where: { departmentId },
      include: {
        user: {
          select: { id: true, email: true, fullName: true, role: true, isActive: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async addMember(departmentId: string, dto: AddDepartmentMemberDto) {
    const department = await this.findOne(departmentId);

    // The target user must belong to the same tenant as the department —
    // never trust a userId alone; a cross-tenant id reads as "not found",
    // same as everywhere else (§6).
    const user = await this.prisma.user.findFirst({
      where: { id: dto.userId, companyId: department.companyId, deletedAt: null },
    });
    if (!user) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found in this company' });
    }

    try {
      return await this.prisma.departmentMember.create({
        data: { departmentId, userId: dto.userId, canReceive: dto.canReceive ?? true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({
          code: 'ALREADY_MEMBER',
          message: 'User is already a member of this department',
        });
      }
      throw error;
    }
  }

  async removeMember(departmentId: string, userId: string) {
    await this.findOne(departmentId);
    const member = await this.prisma.departmentMember.findFirst({ where: { departmentId, userId } });
    if (!member) {
      throw new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Membership not found' });
    }
    await this.prisma.departmentMember.delete({ where: { id: member.id } });
    return { removed: true };
  }
}
