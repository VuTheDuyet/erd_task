import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { InlineQueueService } from '../src/queue/inline-queue.service';
import { FIXTURE_PASSWORD, Fixtures, resetDatabase, seedFixtures } from './fixtures';

// Covers the mandatory Phase 2 test list from the master prompt §22 /
// PHASE 2 spec: cross-tenant → 404, insufficient role → 403, SUPER_ADMIN
// cross-tenant access, invalid/expired token → 401, revoked refresh token
// reuse → 401. A couple of scenarios documented in
// docs/AUTH_RBAC_TENANT_STRATEGY.md §7 (tokenVersion invalidation) and the
// seat-limit rule added during Phase 2 planning are included alongside
// them since they're cheap to cover once the fixtures exist.
describe('Phase 2 — Foundation (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let queue: InlineQueueService;
  let fx: Fixtures;

  async function login(email: string) {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: FIXTURE_PASSWORD });
    return res.body.data as { accessToken: string; refreshToken: string };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = new PrismaClient();
    queue = app.get(InlineQueueService);
  });

  afterAll(async () => {
    await queue.waitForIdle();
    await prisma.$disconnect();
    await app.close();
  });

  beforeEach(async () => {
    // Drains any fire-and-forget jobs (activity log, notifications) still
    // in flight from the previous test before wiping the DB out from
    // under them — otherwise a job can hit a foreign key that
    // resetDatabase() just deleted.
    await queue.waitForIdle();
    await resetDatabase(prisma);
    fx = await seedFixtures(prisma);
  });

  describe('Authentication', () => {
    it('rejects requests with no token (401)', async () => {
      const res = await request(app.getHttpServer()).get('/users/me');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('rejects a malformed/invalid token (401)', async () => {
      const res = await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', 'Bearer not-a-real-token');
      expect(res.status).toBe(401);
    });

    it('logs in with seeded credentials and returns an access+refresh token pair', async () => {
      const tokens = await login(fx.companyAAdmin.email);
      expect(typeof tokens.accessToken).toBe('string');
      expect(typeof tokens.refreshToken).toBe('string');
    });
  });

  describe('Role enforcement (403)', () => {
    it('VIEWER cannot create a department', async () => {
      const { accessToken } = await login(fx.companyAViewer.email);
      const res = await request(app.getHttpServer())
        .post('/departments')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ name: 'Should fail' });
      expect(res.status).toBe(403);
    });

    it('COMPANY_ADMIN cannot call the Super-Admin-only companies API', async () => {
      const { accessToken } = await login(fx.companyAAdmin.email);
      const res = await request(app.getHttpServer())
        .get('/companies')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(res.status).toBe(403);
    });

    it('DEPARTMENT_MEMBER cannot create a user', async () => {
      const { accessToken } = await login(fx.companyAMember.email);
      const res = await request(app.getHttpServer())
        .post('/users')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ email: 'x@test.local', password: 'Passw0rd!123', fullName: 'X', role: 'VIEWER' });
      expect(res.status).toBe(403);
    });
  });

  describe('Tenant isolation (cross-tenant -> 404)', () => {
    it("Company A admin cannot read Company B's department by id", async () => {
      const { accessToken } = await login(fx.companyAAdmin.email);
      const res = await request(app.getHttpServer())
        .get(`/departments/${fx.departmentB.id}`)
        .set('Authorization', `Bearer ${accessToken}`);
      expect(res.status).toBe(404);
    });

    it("Company A admin cannot update Company B's department", async () => {
      const { accessToken } = await login(fx.companyAAdmin.email);
      const res = await request(app.getHttpServer())
        .patch(`/departments/${fx.departmentB.id}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ name: 'hijacked' });
      expect(res.status).toBe(404);
    });

    it('Company A admin cannot read a Company B user by id', async () => {
      const { accessToken } = await login(fx.companyAAdmin.email);
      const res = await request(app.getHttpServer())
        .get(`/users/${fx.companyBAdmin.id}`)
        .set('Authorization', `Bearer ${accessToken}`);
      expect(res.status).toBe(404);
    });

    it("Company A admin listing departments never sees Company B's department", async () => {
      const { accessToken } = await login(fx.companyAAdmin.email);
      const res = await request(app.getHttpServer())
        .get('/departments')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(res.status).toBe(200);
      const ids = res.body.data.items.map((d: { id: string }) => d.id);
      expect(ids).toContain(fx.departmentA.id);
      expect(ids).not.toContain(fx.departmentB.id);
    });
  });

  describe('SUPER_ADMIN cross-tenant access', () => {
    it('can read a department belonging to any company', async () => {
      const { accessToken } = await login(fx.superAdmin.email);
      const res = await request(app.getHttpServer())
        .get(`/departments/${fx.departmentB.id}`)
        .set('Authorization', `Bearer ${accessToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(fx.departmentB.id);
    });

    it('can call the companies API', async () => {
      const { accessToken } = await login(fx.superAdmin.email);
      const res = await request(app.getHttpServer())
        .get('/companies')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(res.status).toBe(200);
    });
  });

  describe('Refresh token lifecycle', () => {
    it('rotates on refresh and rejects reuse of the old token', async () => {
      const { refreshToken } = await login(fx.companyAAdmin.email);

      const first = await request(app.getHttpServer()).post('/auth/refresh').send({ refreshToken });
      expect(first.status).toBe(201);

      const replay = await request(app.getHttpServer()).post('/auth/refresh').send({ refreshToken });
      expect(replay.status).toBe(401);
    });

    it('rejects a refresh token after logout', async () => {
      const { accessToken, refreshToken } = await login(fx.companyAAdmin.email);
      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ refreshToken })
        .expect(200);

      const res = await request(app.getHttpServer()).post('/auth/refresh').send({ refreshToken });
      expect(res.status).toBe(401);
    });
  });

  describe('tokenVersion invalidation', () => {
    it('disabling a user immediately invalidates their existing access token', async () => {
      const { accessToken } = await login(fx.companyAMember.email);
      const admin = await login(fx.companyAAdmin.email);

      await request(app.getHttpServer())
        .patch(`/users/${fx.companyAMember.id}`)
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({ isActive: false })
        .expect(200);

      const res = await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(res.status).toBe(401);
    });
  });

  describe('User seat limit', () => {
    it('rejects creating a user past the company maxUsers quota', async () => {
      // Company A already has 3 active users from the fixture (admin,
      // member, viewer) — capping at 3 means the very next create fails.
      await prisma.company.update({ where: { id: fx.companyA.id }, data: { maxUsers: 3 } });
      const { accessToken } = await login(fx.companyAAdmin.email);

      const res = await request(app.getHttpServer())
        .post('/users')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ email: 'overflow@test.local', password: 'Passw0rd!123', fullName: 'Overflow', role: 'VIEWER' });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('USER_QUOTA_EXCEEDED');
    });
  });
});
