import { PrismaClient, UserRole } from '@prisma/client';
import * as argon2 from 'argon2';

export const FIXTURE_PASSWORD = 'Passw0rd!123';

export interface FixtureUser {
  id: string;
  email: string;
  companyId: string | null;
  role: UserRole;
}

export interface Fixtures {
  companyA: { id: string; slug: string };
  companyB: { id: string; slug: string };
  departmentA: { id: string; companyId: string };
  departmentA2: { id: string; companyId: string };
  departmentB: { id: string; companyId: string };
  superAdmin: FixtureUser;
  companyAAdmin: FixtureUser;
  companyAMember: FixtureUser;
  companyAMember2: FixtureUser;
  companyAViewer: FixtureUser;
  companyBAdmin: FixtureUser;
}

// Deletes in FK-safe (children-before-parents) order. Scoped to exactly
// the tables Phase 2 touches plus their Phase 3+ dependents, so this stays
// correct as more entities get seeded in later phases' fixtures.
export async function resetDatabase(prisma: PrismaClient): Promise<void> {
  await prisma.$transaction([
    prisma.messageMention.deleteMany(),
    prisma.message.deleteMany(),
    prisma.file.deleteMany(),
    prisma.timeEntry.deleteMany(),
    prisma.calendarEvent.deleteMany(),
    prisma.requestStatusHistory.deleteMany(),
    prisma.requestAssignment.deleteMany(),
    prisma.request.deleteMany(),
    prisma.notification.deleteMany(),
    prisma.activityLog.deleteMany(),
    prisma.invitation.deleteMany(),
    prisma.departmentMember.deleteMany(),
    prisma.department.deleteMany(),
    prisma.passwordResetToken.deleteMany(),
    prisma.refreshToken.deleteMany(),
    prisma.user.deleteMany(),
    prisma.company.deleteMany(),
  ]);
}

// Two fully separate tenants, each with the role spread needed by the
// required test scenarios: a SUPER_ADMIN, and Company A with one admin,
// one department member (in departmentA), and one viewer.
export async function seedFixtures(prisma: PrismaClient): Promise<Fixtures> {
  const passwordHash = await argon2.hash(FIXTURE_PASSWORD);

  const companyA = await prisma.company.create({
    data: { name: 'Company A', slug: 'company-a', maxUsers: 10 },
  });
  const companyB = await prisma.company.create({ data: { name: 'Company B', slug: 'company-b' } });

  const departmentA = await prisma.department.create({
    data: { name: 'Dept A', companyId: companyA.id },
  });
  // A second department in the SAME company — used to test that
  // DEPARTMENT_MEMBER visibility/claim/reassign never leaks across
  // departments even within one tenant.
  const departmentA2 = await prisma.department.create({
    data: { name: 'Dept A2', companyId: companyA.id },
  });
  const departmentB = await prisma.department.create({
    data: { name: 'Dept B', companyId: companyB.id },
  });

  const superAdmin = await prisma.user.create({
    data: {
      email: 'super@test.local',
      passwordHash,
      fullName: 'Super Admin',
      role: UserRole.SUPER_ADMIN,
      companyId: null,
    },
  });
  const companyAAdmin = await prisma.user.create({
    data: {
      email: 'admin-a@test.local',
      passwordHash,
      fullName: 'Company A Admin',
      role: UserRole.COMPANY_ADMIN,
      companyId: companyA.id,
    },
  });
  const companyAMember = await prisma.user.create({
    data: {
      email: 'member-a@test.local',
      passwordHash,
      fullName: 'Company A Member',
      role: UserRole.DEPARTMENT_MEMBER,
      companyId: companyA.id,
    },
  });
  const companyAMember2 = await prisma.user.create({
    data: {
      email: 'member-a2@test.local',
      passwordHash,
      fullName: 'Company A Member 2',
      role: UserRole.DEPARTMENT_MEMBER,
      companyId: companyA.id,
    },
  });
  const companyAViewer = await prisma.user.create({
    data: {
      email: 'viewer-a@test.local',
      passwordHash,
      fullName: 'Company A Viewer',
      role: UserRole.VIEWER,
      companyId: companyA.id,
    },
  });
  const companyBAdmin = await prisma.user.create({
    data: {
      email: 'admin-b@test.local',
      passwordHash,
      fullName: 'Company B Admin',
      role: UserRole.COMPANY_ADMIN,
      companyId: companyB.id,
    },
  });

  await prisma.departmentMember.create({
    data: { departmentId: departmentA.id, userId: companyAMember.id, canReceive: true },
  });
  await prisma.departmentMember.create({
    data: { departmentId: departmentA.id, userId: companyAMember2.id, canReceive: true },
  });
  // Viewer role: read-only member for visibility, never eligible to claim.
  await prisma.departmentMember.create({
    data: { departmentId: departmentA.id, userId: companyAViewer.id, canReceive: false },
  });

  return {
    companyA: { id: companyA.id, slug: companyA.slug },
    companyB: { id: companyB.id, slug: companyB.slug },
    departmentA: { id: departmentA.id, companyId: companyA.id },
    departmentA2: { id: departmentA2.id, companyId: companyA.id },
    departmentB: { id: departmentB.id, companyId: companyB.id },
    superAdmin,
    companyAAdmin,
    companyAMember,
    companyAMember2,
    companyAViewer,
    companyBAdmin,
  };
}
