import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import { buildPaginationMeta, PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { CreateCompanyDto } from './dto/create-company.dto';
import { UpdateCompanyDto } from './dto/update-company.dto';

@Injectable()
export class CompaniesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateCompanyDto) {
    const existing = await this.prisma.company.findFirst({ where: { slug: dto.slug } });
    if (existing) throw new ConflictException({ code: 'SLUG_TAKEN', message: 'Slug already in use' });

    return this.prisma.company.create({ data: dto });
  }

  async findAll(query: PaginationQueryDto) {
    const where = { deletedAt: null };
    const [items, total] = await Promise.all([
      this.prisma.company.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.company.count({ where }),
    ]);
    return { items, meta: buildPaginationMeta(query.page, query.limit, total) };
  }

  async findOne(id: string) {
    const company = await this.prisma.company.findFirst({ where: { id, deletedAt: null } });
    if (!company) throw new NotFoundException({ code: 'COMPANY_NOT_FOUND', message: 'Company not found' });
    return company;
  }

  async update(id: string, dto: UpdateCompanyDto) {
    await this.findOne(id);
    if (dto.slug) {
      const existing = await this.prisma.company.findFirst({ where: { slug: dto.slug, NOT: { id } } });
      if (existing) throw new ConflictException({ code: 'SLUG_TAKEN', message: 'Slug already in use' });
    }
    return this.prisma.company.update({ where: { id }, data: dto });
  }

  async setActive(id: string, isActive: boolean) {
    await this.findOne(id);
    return this.prisma.company.update({ where: { id }, data: { isActive } });
  }
}
