import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { InlineQueueService } from '../src/queue/inline-queue.service';
import { FIXTURE_PASSWORD, Fixtures, resetDatabase, seedFixtures } from './fixtures';

// Phase 3 — Request Core. Covers the mandatory test categories from the
// prompt: tenant isolation, role enforcement, status-transition validity,
// and assignment (claim/reassign, single active main assignee).
describe('Phase 3 — Request Core (e2e)', () => {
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

  async function tokenFor(email: string) {
    return (await login(email)).accessToken;
  }

  async function createDraft(email: string, departmentId: string, overrides: Record<string, unknown> = {}) {
    const accessToken = await tokenFor(email);
    const res = await request(app.getHttpServer())
      .post('/requests')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ title: 'Need a new laptop', departmentId, ...overrides });
    return { res, accessToken };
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
    await queue.waitForIdle();
    await resetDatabase(prisma);
    fx = await seedFixtures(prisma);
  });

  describe('Create + Draft editing', () => {
    it('DEPARTMENT_MEMBER creates a DRAFT with processingStatus null', async () => {
      const { res } = await createDraft(fx.companyAMember.email, fx.departmentA.id);
      expect(res.status).toBe(201);
      expect(res.body.data.requestStatus).toBe('DRAFT');
      expect(res.body.data.processingStatus).toBeNull();
      expect(res.body.data.requester.id).toBe(fx.companyAMember.id);
    });

    it('VIEWER cannot create a request', async () => {
      const accessToken = await tokenFor(fx.companyAViewer.email);
      const res = await request(app.getHttpServer())
        .post('/requests')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ title: 'Should fail', departmentId: fx.departmentA.id });
      expect(res.status).toBe(403);
    });

    it('creating a request against another tenant\'s department is 404', async () => {
      const { res } = await createDraft(fx.companyAMember.email, fx.departmentB.id);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('DEPARTMENT_NOT_FOUND');
    });

    it('owner can edit a DRAFT; a non-owner, non-admin member cannot', async () => {
      const { res: created, accessToken: ownerToken } = await createDraft(fx.companyAMember.email, fx.departmentA.id);
      const id = created.body.data.id;

      const ownEdit = await request(app.getHttpServer())
        .patch(`/requests/${id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ title: 'Updated title' });
      expect(ownEdit.status).toBe(200);
      expect(ownEdit.body.data.title).toBe('Updated title');

      const otherToken = await tokenFor(fx.companyAMember2.email);
      const otherEdit = await request(app.getHttpServer())
        .patch(`/requests/${id}`)
        .set('Authorization', `Bearer ${otherToken}`)
        .send({ title: 'Hijacked' });
      expect(otherEdit.status).toBe(403);
    });

    it('editing is rejected once the request is no longer DRAFT', async () => {
      const { res: created, accessToken } = await createDraft(fx.companyAMember.email, fx.departmentA.id);
      const id = created.body.data.id;
      await request(app.getHttpServer())
        .post(`/requests/${id}/submit`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      const edit = await request(app.getHttpServer())
        .patch(`/requests/${id}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ title: 'Too late' });
      expect(edit.status).toBe(409);
      expect(edit.body.error.code).toBe('REQUEST_NOT_DRAFT');
    });
  });

  describe('Tenant isolation (cross-tenant -> 404)', () => {
    it("Company B admin cannot read Company A's request", async () => {
      const { res: created } = await createDraft(fx.companyAMember.email, fx.departmentA.id);
      const id = created.body.data.id;

      const otherCompanyToken = await tokenFor(fx.companyBAdmin.email);
      const res = await request(app.getHttpServer())
        .get(`/requests/${id}`)
        .set('Authorization', `Bearer ${otherCompanyToken}`);
      expect(res.status).toBe(404);
    });

    it('SUPER_ADMIN can read a request belonging to any company', async () => {
      const { res: created } = await createDraft(fx.companyAMember.email, fx.departmentA.id);
      const id = created.body.data.id;

      const superToken = await tokenFor(fx.superAdmin.email);
      const res = await request(app.getHttpServer())
        .get(`/requests/${id}`)
        .set('Authorization', `Bearer ${superToken}`);
      expect(res.status).toBe(200);
    });
  });

  describe('Request status transitions', () => {
    it('submit sets processingStatus=NOT_RECEIVED and records both history entries', async () => {
      const { res: created, accessToken } = await createDraft(fx.companyAMember.email, fx.departmentA.id);
      const id = created.body.data.id;

      const res = await request(app.getHttpServer())
        .post(`/requests/${id}/submit`)
        .set('Authorization', `Bearer ${accessToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.requestStatus).toBe('SUBMITTED');
      expect(res.body.data.processingStatus).toBe('NOT_RECEIVED');

      const history = await prisma.requestStatusHistory.findMany({ where: { requestId: id } });
      expect(history).toHaveLength(2);
      expect(history.map((h) => h.statusType).sort()).toEqual(['PROCESSING_STATUS', 'REQUEST_STATUS']);
    });

    it('cannot submit an already-SUBMITTED request', async () => {
      const { res: created, accessToken } = await createDraft(fx.companyAMember.email, fx.departmentA.id);
      const id = created.body.data.id;
      await request(app.getHttpServer()).post(`/requests/${id}/submit`).set('Authorization', `Bearer ${accessToken}`);

      const res = await request(app.getHttpServer())
        .post(`/requests/${id}/submit`)
        .set('Authorization', `Bearer ${accessToken}`);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('INVALID_REQUEST_STATUS_TRANSITION');
    });

    it('cannot cancel a SUBMITTED request once it has been received', async () => {
      const { res: created, accessToken: ownerToken } = await createDraft(fx.companyAMember.email, fx.departmentA.id);
      const id = created.body.data.id;
      await request(app.getHttpServer()).post(`/requests/${id}/submit`).set('Authorization', `Bearer ${ownerToken}`);

      const claimerToken = await tokenFor(fx.companyAMember2.email);
      await request(app.getHttpServer()).post(`/requests/${id}/claim`).set('Authorization', `Bearer ${claimerToken}`).expect(200);

      const res = await request(app.getHttpServer())
        .post(`/requests/${id}/cancel`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ALREADY_RECEIVED');
    });

    it('cannot close before processing has reached a terminal state', async () => {
      const { res: created, accessToken } = await createDraft(fx.companyAMember.email, fx.departmentA.id);
      const id = created.body.data.id;
      await request(app.getHttpServer()).post(`/requests/${id}/submit`).set('Authorization', `Bearer ${accessToken}`);

      const res = await request(app.getHttpServer())
        .post(`/requests/${id}/close`)
        .set('Authorization', `Bearer ${accessToken}`);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('PROCESSING_NOT_FINISHED');
    });
  });

  describe('Assignment (claim / reassign)', () => {
    async function submitAndClaim(requesterEmail: string, claimerEmail: string, departmentId: string) {
      const { res: created, accessToken: requesterToken } = await createDraft(requesterEmail, departmentId);
      const id = created.body.data.id;
      await request(app.getHttpServer()).post(`/requests/${id}/submit`).set('Authorization', `Bearer ${requesterToken}`);
      const claimerToken = await tokenFor(claimerEmail);
      const claimRes = await request(app.getHttpServer())
        .post(`/requests/${id}/claim`)
        .set('Authorization', `Bearer ${claimerToken}`);
      return { id, requesterToken, claimerToken, claimRes };
    }

    it('claiming sets processingStatus=RECEIVED, receivedAt, and creates the main assignment', async () => {
      const { id, claimRes } = await submitAndClaim(fx.companyAMember.email, fx.companyAMember2.email, fx.departmentA.id);
      expect(claimRes.status).toBe(200);
      expect(claimRes.body.data.processingStatus).toBe('RECEIVED');
      expect(claimRes.body.data.receivedAt).not.toBeNull();
      expect(claimRes.body.data.assignments).toHaveLength(1);
      expect(claimRes.body.data.assignments[0].user.id).toBe(fx.companyAMember2.id);

      const assignment = await prisma.requestAssignment.findFirst({ where: { requestId: id } });
      expect(assignment?.isMainAssignee).toBe(true);
      expect(assignment?.unassignedAt).toBeNull();
    });

    it('a requester who is not a member of the target department cannot claim their own request', async () => {
      // companyAMember is not a member of departmentA2.
      const { res: created, accessToken } = await createDraft(fx.companyAMember.email, fx.departmentA2.id);
      const requestId = created.body.data.id;
      await request(app.getHttpServer()).post(`/requests/${requestId}/submit`).set('Authorization', `Bearer ${accessToken}`);

      const res = await request(app.getHttpServer())
        .post(`/requests/${requestId}/claim`)
        .set('Authorization', `Bearer ${accessToken}`);
      expect(res.status).toBe(403);
    });

    it('only the current assignee or a company admin can change the processing status', async () => {
      const { id, claimerToken } = await submitAndClaim(fx.companyAMember.email, fx.companyAMember2.email, fx.departmentA.id);

      const bystanderToken = await tokenFor(fx.companyAMember.email);
      const blocked = await request(app.getHttpServer())
        .patch(`/requests/${id}/processing-status`)
        .set('Authorization', `Bearer ${bystanderToken}`)
        .send({ status: 'IN_PROGRESS' });
      expect(blocked.status).toBe(403);

      const allowed = await request(app.getHttpServer())
        .patch(`/requests/${id}/processing-status`)
        .set('Authorization', `Bearer ${claimerToken}`)
        .send({ status: 'IN_PROGRESS' });
      expect(allowed.status).toBe(200);
      expect(allowed.body.data.processingStatus).toBe('IN_PROGRESS');
    });

    it('reassign closes the old assignment and activates exactly one new main assignee', async () => {
      const { id, claimerToken } = await submitAndClaim(fx.companyAMember.email, fx.companyAMember2.email, fx.departmentA.id);
      await request(app.getHttpServer())
        .patch(`/requests/${id}/processing-status`)
        .set('Authorization', `Bearer ${claimerToken}`)
        .send({ status: 'IN_PROGRESS' })
        .expect(200);

      const adminToken = await tokenFor(fx.companyAAdmin.email);
      const res = await request(app.getHttpServer())
        .post(`/requests/${id}/reassign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ userId: fx.companyAMember.id });
      expect(res.status).toBe(200);
      expect(res.body.data.assignments).toHaveLength(1);
      expect(res.body.data.assignments[0].user.id).toBe(fx.companyAMember.id);

      const allAssignments = await prisma.requestAssignment.findMany({ where: { requestId: id } });
      expect(allAssignments).toHaveLength(2);
      const active = allAssignments.filter((a) => a.unassignedAt === null);
      expect(active).toHaveLength(1);
      expect(active[0]?.userId).toBe(fx.companyAMember.id);
    });

    it('cannot reassign to a user outside the request\'s department', async () => {
      const { id } = await submitAndClaim(fx.companyAMember.email, fx.companyAMember2.email, fx.departmentA.id);
      const adminToken = await tokenFor(fx.companyAAdmin.email);

      const res = await request(app.getHttpServer())
        .post(`/requests/${id}/reassign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ userId: fx.companyBAdmin.id });
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('USER_NOT_ELIGIBLE');
    });
  });

  describe('Full happy path', () => {
    it('DRAFT -> SUBMITTED -> RECEIVED -> IN_PROGRESS -> COMPLETED -> CLOSED', async () => {
      const { res: created, accessToken: requesterToken } = await createDraft(
        fx.companyAMember.email,
        fx.departmentA.id,
      );
      const id = created.body.data.id;

      await request(app.getHttpServer()).post(`/requests/${id}/submit`).set('Authorization', `Bearer ${requesterToken}`).expect(200);

      const handlerToken = await tokenFor(fx.companyAMember2.email);
      await request(app.getHttpServer()).post(`/requests/${id}/claim`).set('Authorization', `Bearer ${handlerToken}`).expect(200);

      await request(app.getHttpServer())
        .patch(`/requests/${id}/processing-status`)
        .set('Authorization', `Bearer ${handlerToken}`)
        .send({ status: 'IN_PROGRESS' })
        .expect(200);

      const completed = await request(app.getHttpServer())
        .patch(`/requests/${id}/processing-status`)
        .set('Authorization', `Bearer ${handlerToken}`)
        .send({ status: 'COMPLETED' });
      expect(completed.status).toBe(200);
      expect(completed.body.data.completedAt).not.toBeNull();

      const closed = await request(app.getHttpServer())
        .post(`/requests/${id}/close`)
        .set('Authorization', `Bearer ${requesterToken}`);
      expect(closed.status).toBe(200);
      expect(closed.body.data.requestStatus).toBe('CLOSED');
    });
  });
});
