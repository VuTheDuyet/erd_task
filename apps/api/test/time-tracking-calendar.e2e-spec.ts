import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { InlineQueueService } from '../src/queue/inline-queue.service';
import { FIXTURE_PASSWORD, Fixtures, resetDatabase, seedFixtures } from './fixtures';

describe('Phase 6 — Time Tracking & Calendar (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let queue: InlineQueueService;
  let fx: Fixtures;

  async function tokenFor(email: string) {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: FIXTURE_PASSWORD });
    return res.body.data.accessToken as string;
  }

  async function createClaimedRequest(requesterEmail: string, claimerEmail: string, departmentId: string) {
    const requesterToken = await tokenFor(requesterEmail);
    const created = await request(app.getHttpServer())
      .post('/requests')
      .set('Authorization', `Bearer ${requesterToken}`)
      .send({ title: 'Time tracking target', departmentId });
    const requestId = created.body.data.id as string;
    await request(app.getHttpServer()).post(`/requests/${requestId}/submit`).set('Authorization', `Bearer ${requesterToken}`);

    const claimerToken = await tokenFor(claimerEmail);
    await request(app.getHttpServer()).post(`/requests/${requestId}/claim`).set('Authorization', `Bearer ${claimerToken}`);
    await queue.waitForIdle();

    return { requestId, requesterToken, claimerToken };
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

  describe('Timer start/stop', () => {
    it('starting a timer creates a TRACKED entry and advances RECEIVED -> IN_PROGRESS', async () => {
      const { requestId, claimerToken } = await createClaimedRequest(
        fx.companyAMember.email,
        fx.companyAMember2.email,
        fx.departmentA.id,
      );

      const started = await request(app.getHttpServer())
        .post(`/requests/${requestId}/time-entries/start`)
        .set('Authorization', `Bearer ${claimerToken}`);
      expect(started.status).toBe(200);
      expect(started.body.data.type).toBe('TRACKED');
      expect(started.body.data.endedAt).toBeNull();

      const req = await request(app.getHttpServer())
        .get(`/requests/${requestId}`)
        .set('Authorization', `Bearer ${claimerToken}`);
      expect(req.body.data.processingStatus).toBe('IN_PROGRESS');
    });

    it('cannot start a second timer while one is already active', async () => {
      const { requestId, claimerToken } = await createClaimedRequest(
        fx.companyAMember.email,
        fx.companyAMember2.email,
        fx.departmentA.id,
      );
      await request(app.getHttpServer())
        .post(`/requests/${requestId}/time-entries/start`)
        .set('Authorization', `Bearer ${claimerToken}`);

      const res = await request(app.getHttpServer())
        .post(`/requests/${requestId}/time-entries/start`)
        .set('Authorization', `Bearer ${claimerToken}`);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ACTIVE_TIMER_EXISTS');
    });

    it('only the assignee or an admin can start a timer', async () => {
      const { requestId } = await createClaimedRequest(fx.companyAMember.email, fx.companyAMember2.email, fx.departmentA.id);
      const bystanderToken = await tokenFor(fx.companyAMember.email);

      const res = await request(app.getHttpServer())
        .post(`/requests/${requestId}/time-entries/start`)
        .set('Authorization', `Bearer ${bystanderToken}`);
      expect(res.status).toBe(403);
    });

    it('stopping a timer computes durationSeconds', async () => {
      const { requestId, claimerToken } = await createClaimedRequest(
        fx.companyAMember.email,
        fx.companyAMember2.email,
        fx.departmentA.id,
      );
      const started = await request(app.getHttpServer())
        .post(`/requests/${requestId}/time-entries/start`)
        .set('Authorization', `Bearer ${claimerToken}`);
      const entryId = started.body.data.id;

      await new Promise((resolve) => setTimeout(resolve, 1100));

      const stopped = await request(app.getHttpServer())
        .post(`/time-entries/${entryId}/stop`)
        .set('Authorization', `Bearer ${claimerToken}`);
      expect(stopped.status).toBe(200);
      expect(stopped.body.data.endedAt).not.toBeNull();
      expect(stopped.body.data.durationSeconds).toBeGreaterThanOrEqual(1);
    });

    it("a non-owner, non-admin cannot stop someone else's timer", async () => {
      const { requestId, claimerToken } = await createClaimedRequest(
        fx.companyAMember.email,
        fx.companyAMember2.email,
        fx.departmentA.id,
      );
      const started = await request(app.getHttpServer())
        .post(`/requests/${requestId}/time-entries/start`)
        .set('Authorization', `Bearer ${claimerToken}`);
      const entryId = started.body.data.id;

      const bystanderToken = await tokenFor(fx.companyAMember.email);
      const res = await request(app.getHttpServer())
        .post(`/time-entries/${entryId}/stop`)
        .set('Authorization', `Bearer ${bystanderToken}`);
      expect(res.status).toBe(403);
    });
  });

  describe('Manual entries', () => {
    it('a company admin can create a manual entry; a department member cannot', async () => {
      const { requestId, claimerToken } = await createClaimedRequest(
        fx.companyAMember.email,
        fx.companyAMember2.email,
        fx.departmentA.id,
      );

      const blocked = await request(app.getHttpServer())
        .post(`/requests/${requestId}/time-entries`)
        .set('Authorization', `Bearer ${claimerToken}`)
        .send({ startedAt: '2026-01-01T09:00:00.000Z', endedAt: '2026-01-01T10:00:00.000Z' });
      expect(blocked.status).toBe(403);

      const adminToken = await tokenFor(fx.companyAAdmin.email);
      const allowed = await request(app.getHttpServer())
        .post(`/requests/${requestId}/time-entries`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          userId: fx.companyAMember2.id,
          startedAt: '2026-01-01T09:00:00.000Z',
          endedAt: '2026-01-01T10:30:00.000Z',
          description: 'Backfilled work',
        });
      expect(allowed.status).toBe(201);
      expect(allowed.body.data.type).toBe('MANUAL');
      expect(allowed.body.data.durationSeconds).toBe(90 * 60);
    });

    it('rejects endedAt before startedAt with 400', async () => {
      const { requestId } = await createClaimedRequest(fx.companyAMember.email, fx.companyAMember2.email, fx.departmentA.id);
      const adminToken = await tokenFor(fx.companyAAdmin.email);
      const res = await request(app.getHttpServer())
        .post(`/requests/${requestId}/time-entries`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ startedAt: '2026-01-01T10:00:00.000Z', endedAt: '2026-01-01T09:00:00.000Z' });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_TIME_RANGE');
    });

    it('rejects a manual entry that overlaps an existing one for the same user', async () => {
      const { requestId } = await createClaimedRequest(fx.companyAMember.email, fx.companyAMember2.email, fx.departmentA.id);
      const adminToken = await tokenFor(fx.companyAAdmin.email);
      await request(app.getHttpServer())
        .post(`/requests/${requestId}/time-entries`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ userId: fx.companyAMember2.id, startedAt: '2026-01-02T09:00:00.000Z', endedAt: '2026-01-02T10:00:00.000Z' });

      const res = await request(app.getHttpServer())
        .post(`/requests/${requestId}/time-entries`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ userId: fx.companyAMember2.id, startedAt: '2026-01-02T09:30:00.000Z', endedAt: '2026-01-02T11:00:00.000Z' });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('TIME_ENTRY_OVERLAP');
    });
  });

  describe('Viewing, editing, deleting entries', () => {
    it('anyone who can see the request can list its time entries, including a VIEWER', async () => {
      const { requestId } = await createClaimedRequest(fx.companyAMember.email, fx.companyAMember2.email, fx.departmentA.id);
      const adminToken = await tokenFor(fx.companyAAdmin.email);
      await request(app.getHttpServer())
        .post(`/requests/${requestId}/time-entries`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ userId: fx.companyAMember2.id, startedAt: '2026-01-03T09:00:00.000Z', endedAt: '2026-01-03T10:00:00.000Z' });

      const viewerToken = await tokenFor(fx.companyAViewer.email);
      const res = await request(app.getHttpServer())
        .get(`/requests/${requestId}/time-entries`)
        .set('Authorization', `Bearer ${viewerToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBeGreaterThan(0);
    });

    it('the owner can update their own entry description; another member cannot', async () => {
      const { requestId, claimerToken } = await createClaimedRequest(
        fx.companyAMember.email,
        fx.companyAMember2.email,
        fx.departmentA.id,
      );
      const started = await request(app.getHttpServer())
        .post(`/requests/${requestId}/time-entries/start`)
        .set('Authorization', `Bearer ${claimerToken}`);
      const entryId = started.body.data.id;

      const ok = await request(app.getHttpServer())
        .patch(`/time-entries/${entryId}`)
        .set('Authorization', `Bearer ${claimerToken}`)
        .send({ description: 'Investigating root cause' });
      expect(ok.status).toBe(200);
      expect(ok.body.data.description).toBe('Investigating root cause');

      const bystanderToken = await tokenFor(fx.companyAMember.email);
      const blocked = await request(app.getHttpServer())
        .patch(`/time-entries/${entryId}`)
        .set('Authorization', `Bearer ${bystanderToken}`)
        .send({ description: 'hijacked' });
      expect(blocked.status).toBe(403);
    });

    it('GET /time-entries/me only returns the caller\'s own entries', async () => {
      const { requestId, claimerToken } = await createClaimedRequest(
        fx.companyAMember.email,
        fx.companyAMember2.email,
        fx.departmentA.id,
      );
      await request(app.getHttpServer())
        .post(`/requests/${requestId}/time-entries/start`)
        .set('Authorization', `Bearer ${claimerToken}`);

      const res = await request(app.getHttpServer())
        .get('/time-entries/me')
        .set('Authorization', `Bearer ${claimerToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.items.every((e: { userId: string }) => e.userId === fx.companyAMember2.id)).toBe(true);
    });
  });

  describe('Calendar events', () => {
    it('a private event is visible to its owner but not to another user (404)', async () => {
      const token = await tokenFor(fx.companyAMember.email);
      const created = await request(app.getHttpServer())
        .post('/calendar')
        .set('Authorization', `Bearer ${token}`)
        .send({ title: 'Personal note', eventType: 'REMINDER', startDate: '2026-06-01T09:00:00.000Z' });
      expect(created.status).toBe(201);
      const eventId = created.body.data.id;

      const own = await request(app.getHttpServer()).get(`/calendar/${eventId}`).set('Authorization', `Bearer ${token}`);
      expect(own.status).toBe(200);

      const otherToken = await tokenFor(fx.companyAMember2.email);
      const other = await request(app.getHttpServer()).get(`/calendar/${eventId}`).set('Authorization', `Bearer ${otherToken}`);
      expect(other.status).toBe(404);
    });

    it('an admin-created public event is visible to other company members', async () => {
      const adminToken = await tokenFor(fx.companyAAdmin.email);
      const created = await request(app.getHttpServer())
        .post('/calendar')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: 'All-hands', eventType: 'MEETING', startDate: '2026-06-02T09:00:00.000Z', isPublic: true });
      expect(created.body.data.isPublic).toBe(true);

      const memberToken = await tokenFor(fx.companyAMember.email);
      const res = await request(app.getHttpServer())
        .get(`/calendar/${created.body.data.id}`)
        .set('Authorization', `Bearer ${memberToken}`);
      expect(res.status).toBe(200);
    });

    it('a non-admin cannot mark their own event public', async () => {
      const token = await tokenFor(fx.companyAMember.email);
      const created = await request(app.getHttpServer())
        .post('/calendar')
        .set('Authorization', `Bearer ${token}`)
        .send({ title: 'Trying to broadcast', eventType: 'TASK', startDate: '2026-06-03T09:00:00.000Z', isPublic: true });
      expect(created.body.data.isPublic).toBe(false);
    });

    it('rejects endDate at or before startDate with 400', async () => {
      const token = await tokenFor(fx.companyAMember.email);
      const res = await request(app.getHttpServer())
        .post('/calendar')
        .set('Authorization', `Bearer ${token}`)
        .send({
          title: 'Bad range',
          eventType: 'TASK',
          startDate: '2026-06-04T10:00:00.000Z',
          endDate: '2026-06-04T09:00:00.000Z',
        });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_TIME_RANGE');
    });

    it('auto-creates a DEADLINE event when a request is created with a deadline', async () => {
      const token = await tokenFor(fx.companyAMember.email);
      const created = await request(app.getHttpServer())
        .post('/requests')
        .set('Authorization', `Bearer ${token}`)
        .send({ title: 'Has a deadline', departmentId: fx.departmentA.id, deadline: '2026-07-15T00:00:00.000Z' });
      expect(created.status).toBe(201);

      const events = await request(app.getHttpServer())
        .get('/calendar')
        .query({ from: '2026-07-01T00:00:00.000Z', to: '2026-07-31T23:59:59.000Z' })
        .set('Authorization', `Bearer ${token}`);
      expect(events.status).toBe(200);
      const deadlineEvent = events.body.data.items.find(
        (e: { requestId: string; eventType: string }) => e.requestId === created.body.data.id && e.eventType === 'DEADLINE',
      );
      expect(deadlineEvent).toBeDefined();
    });

    it("Company B cannot see Company A's calendar events", async () => {
      const token = await tokenFor(fx.companyAAdmin.email);
      const created = await request(app.getHttpServer())
        .post('/calendar')
        .set('Authorization', `Bearer ${token}`)
        .send({ title: 'Company A only', eventType: 'MEETING', startDate: '2026-06-05T09:00:00.000Z', isPublic: true });

      const otherToken = await tokenFor(fx.companyBAdmin.email);
      const res = await request(app.getHttpServer())
        .get(`/calendar/${created.body.data.id}`)
        .set('Authorization', `Bearer ${otherToken}`);
      expect(res.status).toBe(404);
    });
  });

  describe('Dashboard', () => {
    it('overview shape differs by role', async () => {
      const adminToken = await tokenFor(fx.companyAAdmin.email);
      const adminOverview = await request(app.getHttpServer()).get('/dashboard/overview').set('Authorization', `Bearer ${adminToken}`);
      expect(adminOverview.body.data.scope).toBe('COMPANY');
      expect(adminOverview.body.data).toHaveProperty('totalDepartments');

      const memberToken = await tokenFor(fx.companyAMember.email);
      const memberOverview = await request(app.getHttpServer()).get('/dashboard/overview').set('Authorization', `Bearer ${memberToken}`);
      expect(memberOverview.body.data.scope).toBe('PERSONAL');
      expect(memberOverview.body.data).toHaveProperty('myCreatedRequests');
    });

    it('team stats are admin-only', async () => {
      const memberToken = await tokenFor(fx.companyAMember.email);
      const blocked = await request(app.getHttpServer()).get('/dashboard/team').set('Authorization', `Bearer ${memberToken}`);
      expect(blocked.status).toBe(403);

      const adminToken = await tokenFor(fx.companyAAdmin.email);
      const allowed = await request(app.getHttpServer()).get('/dashboard/team').set('Authorization', `Bearer ${adminToken}`);
      expect(allowed.status).toBe(200);
    });

    it('my-time reflects a logged manual entry', async () => {
      const { requestId } = await createClaimedRequest(fx.companyAMember.email, fx.companyAMember2.email, fx.departmentA.id);
      const adminToken = await tokenFor(fx.companyAAdmin.email);
      await request(app.getHttpServer())
        .post(`/requests/${requestId}/time-entries`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ userId: fx.companyAMember2.id, startedAt: '2026-01-04T09:00:00.000Z', endedAt: '2026-01-04T10:00:00.000Z' });

      const claimerToken = await tokenFor(fx.companyAMember2.email);
      const res = await request(app.getHttpServer())
        .get('/dashboard/my-time')
        .query({ from: '2026-01-01T00:00:00.000Z', to: '2026-01-10T00:00:00.000Z' })
        .set('Authorization', `Bearer ${claimerToken}`);
      expect(res.body.data.totalSeconds).toBe(3600);
    });
  });

  describe('Reports', () => {
    it('time-tracking report totals match logged entries', async () => {
      const { requestId } = await createClaimedRequest(fx.companyAMember.email, fx.companyAMember2.email, fx.departmentA.id);
      const adminToken = await tokenFor(fx.companyAAdmin.email);
      await request(app.getHttpServer())
        .post(`/requests/${requestId}/time-entries`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ userId: fx.companyAMember2.id, startedAt: '2026-01-05T09:00:00.000Z', endedAt: '2026-01-05T11:00:00.000Z' });

      const res = await request(app.getHttpServer())
        .get('/reports/time-tracking')
        .query({ from: '2026-01-01T00:00:00.000Z', to: '2026-01-10T00:00:00.000Z' })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.totalSeconds).toBeGreaterThanOrEqual(7200);
    });

    it('request-metrics is admin-only', async () => {
      const memberToken = await tokenFor(fx.companyAMember.email);
      const blocked = await request(app.getHttpServer()).get('/reports/request-metrics').set('Authorization', `Bearer ${memberToken}`);
      expect(blocked.status).toBe(403);

      const adminToken = await tokenFor(fx.companyAAdmin.email);
      const allowed = await request(app.getHttpServer()).get('/reports/request-metrics').set('Authorization', `Bearer ${adminToken}`);
      expect(allowed.status).toBe(200);
      expect(typeof allowed.body.data.createdCount).toBe('number');
    });
  });
});
