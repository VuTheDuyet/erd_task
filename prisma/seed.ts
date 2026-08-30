import { PrismaClient, UserRole } from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();

// Dev-only seed data — not for staging/production. Fixed password so the
// accounts are easy to log in with locally; see README.md.
const SEED_PASSWORD = 'Passw0rd!123';

async function main() {
  const passwordHash = await argon2.hash(SEED_PASSWORD);

  const superAdmin = await prisma.user.upsert({
    where: { email: 'super.admin@erd-task.dev' },
    update: {},
    create: {
      email: 'super.admin@erd-task.dev',
      passwordHash,
      fullName: 'System Super Admin',
      role: UserRole.SUPER_ADMIN,
      companyId: null,
    },
  });

  const company = await prisma.company.upsert({
    where: { slug: 'acme-corp' },
    update: {},
    create: {
      name: 'Acme Corp',
      slug: 'acme-corp',
      maxUsers: 20,
    },
  });

  const department = await prisma.department.upsert({
    where: { id: '10000000-0000-4000-8000-000000000001' },
    update: {},
    create: {
      id: '10000000-0000-4000-8000-000000000001',
      companyId: company.id,
      name: 'IT Support',
      description: 'Handles internal IT requests',
    },
  });

  const companyAdmin = await prisma.user.upsert({
    where: { email: 'admin@acme-corp.dev' },
    update: {},
    create: {
      email: 'admin@acme-corp.dev',
      passwordHash,
      fullName: 'Acme Company Admin',
      role: UserRole.COMPANY_ADMIN,
      companyId: company.id,
    },
  });

  const departmentMember = await prisma.user.upsert({
    where: { email: 'staff@acme-corp.dev' },
    update: {},
    create: {
      email: 'staff@acme-corp.dev',
      passwordHash,
      fullName: 'Acme IT Staff',
      role: UserRole.DEPARTMENT_MEMBER,
      companyId: company.id,
    },
  });

  const viewer = await prisma.user.upsert({
    where: { email: 'viewer@acme-corp.dev' },
    update: {},
    create: {
      email: 'viewer@acme-corp.dev',
      passwordHash,
      fullName: 'Acme Viewer',
      role: UserRole.VIEWER,
      companyId: company.id,
    },
  });

  await prisma.departmentMember.upsert({
    where: { departmentId_userId: { departmentId: department.id, userId: departmentMember.id } },
    update: {},
    create: { departmentId: department.id, userId: departmentMember.id, canReceive: true },
  });

  console.log('Seed complete. Accounts (all use password: %s):', SEED_PASSWORD);
  console.log(`  SUPER_ADMIN      ${superAdmin.email}`);
  console.log(`  COMPANY_ADMIN    ${companyAdmin.email}  (company: ${company.slug})`);
  console.log(`  DEPARTMENT_MEMBER ${departmentMember.email}  (department: ${department.name})`);
  console.log(`  VIEWER           ${viewer.email}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
