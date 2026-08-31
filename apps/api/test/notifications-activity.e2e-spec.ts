import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { InlineQueueService } from '../src/queue/inline-queue.service';
import { LogEmailService } from '../src/email/log-email.service';
import { FIXTURE_PASSWORD, Fixtures, resetDatabase, seedFixtures } from './fixtures';

// Phase 5 — Notification & Activity Log. Covers the mandatory categories:
// notifications created for the right recipients on the right events,
// mark-read / mark-all-read, cross-user 404, activity log recorded per
// action, no update/delete route exists for a log row, tenant isolation,
// and non-admin visibility limited to "own" activity.
describe('Phase 5 — Notification & Activity Log (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let queue: InlineQueueService;
  let emailService: LogEmailService;
  let fx: Fixtures;

  async function tokenFor(email: string) {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: FIXTURE_PASSWORD });
    return res.body.data.accessToken as string;
  }

  async function createSubmittedRequest(requesterEmail: string, departmentId: string) {
    const token = await tokenFor(requesterEmail);
    const created = await request(app.getHttpServer())
      .post('/requests')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Need help', departmentId });
    const requestId = created.body.data.id as string;
    await request(app.getHttpServer())
      .post(`/requests/${requestId}/submit`)
      .set('Authorization', `Bearer ${token}`);
    await queue.waitForIdle();
    return { requestId, requesterToken: token };
  }

  async function notificationsFor(email: string) {
    const token = await tokenFor(email);
    const res = await request(app.getHttpServer())
      .get('/notifications')
      .set('Authorization', `Bearer ${token}`);
    return { token, items: res.body.data.items as Array<{ id: string; type: string; isRead: boolean }> };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = new PrismaClient();
    queue = app.get(InlineQueueService);
    emailService = app.get(LogEmailService);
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
    emailService.clear();
  });

  describe('Notification on request submitted', () => {
    it('notifies the Company Admin, not the requester themselves', async () => {
      await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);

      const admin = await notificationsFor(fx.companyAAdmin.email);
      expect(admin.items.some((n) => n.type === 'REQUEST_SUBMITTED')).toBe(true);

      const requester = await notificationsFor(fx.companyAMember.email);
      expect(requester.items.some((n) => n.type === 'REQUEST_SUBMITTED')).toBe(false);
    });

    it('renders and "sends" the paired email via the log driver', async () => {
      await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const sent = emailService.sentEmails.find((e) => e.template === 'request-submitted');
      expect(sent).toBeDefined();
      expect(sent?.to).toBe(fx.companyAAdmin.email);
      expect(sent?.html).toContain('Dept A');
    });
  });

  describe('Notification on claim and status change', () => {
    it('claiming notifies the requester, not the claimer', async () => {
      const { requestId } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const claimerToken = await tokenFor(fx.companyAMember2.email);
      await request(app.getHttpServer()).post(`/requests/${requestId}/claim`).set('Authorization', `Bearer ${claimerToken}`);
      await queue.waitForIdle();

      const requester = await notificationsFor(fx.companyAMember.email);
      expect(requester.items.some((n) => n.type === 'REQUEST_ASSIGNED')).toBe(true);

      const claimer = await notificationsFor(fx.companyAMember2.email);
      expect(claimer.items.some((n) => n.type === 'REQUEST_ASSIGNED')).toBe(false);
    });

    it('a processing-status change notifies the requester but not the actor who made it', async () => {
      const { requestId } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const claimerToken = await tokenFor(fx.companyAMember2.email);
      await request(app.getHttpServer()).post(`/requests/${requestId}/claim`).set('Authorization', `Bearer ${claimerToken}`);
      await queue.waitForIdle();

      await request(app.getHttpServer())
        .patch(`/requests/${requestId}/processing-status`)
        .set('Authorization', `Bearer ${claimerToken}`)
        .send({ status: 'IN_PROGRESS' });
      await queue.waitForIdle();

      const requester = await notificationsFor(fx.companyAMember.email);
      expect(requester.items.some((n) => n.type === 'STATUS_CHANGED')).toBe(true);

      const assignee = await notificationsFor(fx.companyAMember2.email);
      expect(assignee.items.some((n) => n.type === 'STATUS_CHANGED')).toBe(false);
    });
  });

  describe('Notification on new message and mention', () => {
    it('a new message notifies the requester when sent by the assignee', async () => {
      const { requestId } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const claimerToken = await tokenFor(fx.companyAMember2.email);
      await request(app.getHttpServer()).post(`/requests/${requestId}/claim`).set('Authorization', `Bearer ${claimerToken}`);
      await queue.waitForIdle();

      await request(app.getHttpServer())
        .post(`/requests/${requestId}/messages`)
        .set('Authorization', `Bearer ${claimerToken}`)
        .field('content', 'Working on it now');
      await queue.waitForIdle();

      const requester = await notificationsFor(fx.companyAMember.email);
      expect(requester.items.some((n) => n.type === 'NEW_MESSAGE')).toBe(true);
    });

    it('mentioning a user creates a MENTION notification for them', async () => {
      const { requestId, requesterToken } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);

      const res = await request(app.getHttpServer())
        .post(`/requests/${requestId}/messages`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .field('content', 'Looping in a viewer')
        .field('mentionedUserIds', fx.companyAViewer.id);
      expect(res.status).toBe(201);
      await queue.waitForIdle();

      const viewer = await notificationsFor(fx.companyAViewer.email);
      expect(viewer.items.some((n) => n.type === 'MENTION')).toBe(true);

      const mentionRow = await prisma.messageMention.findFirst({
        where: { messageId: res.body.data.id, mentionedUserId: fx.companyAViewer.id },
      });
      expect(mentionRow).not.toBeNull();
    });

    it('mentioning a user from another company is rejected', async () => {
      const { requestId, requesterToken } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const res = await request(app.getHttpServer())
        .post(`/requests/${requestId}/messages`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .field('content', 'Cross-tenant mention attempt')
        .field('mentionedUserIds', fx.companyBAdmin.id);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('MENTIONED_USER_NOT_FOUND');
    });
  });

  describe('Mark read / mark all read', () => {
    it('marks a single notification as read', async () => {
      await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const { token, items } = await notificationsFor(fx.companyAAdmin.email);
      const id = items[0]!.id;

      const res = await request(app.getHttpServer())
        .patch(`/notifications/${id}/read`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.isRead).toBe(true);
      expect(res.body.data.readAt).not.toBeNull();
    });

    it('mark-all-read clears every unread notification for the caller', async () => {
      await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const { token } = await notificationsFor(fx.companyAAdmin.email);

      const res = await request(app.getHttpServer())
        .post('/notifications/mark-all-read')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);

      const after = await notificationsFor(fx.companyAAdmin.email);
      expect(after.items.every((n) => n.isRead)).toBe(true);
    });

    it("cannot mark another user's notification as read (404)", async () => {
      await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const { items } = await notificationsFor(fx.companyAAdmin.email);
      const adminNotificationId = items[0]!.id;

      const otherToken = await tokenFor(fx.companyAMember.email);
      const res = await request(app.getHttpServer())
        .patch(`/notifications/${adminNotificationId}/read`)
        .set('Authorization', `Bearer ${otherToken}`);
      expect(res.status).toBe(404);
    });
  });

  describe('Activity log', () => {
    it('records an entry for a mutating, authenticated action', async () => {
      const { requestId } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);

      const adminToken = await tokenFor(fx.companyAAdmin.email);
      const res = await request(app.getHttpServer())
        .get('/activity-logs')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      const submitEntry = res.body.data.items.find(
        (l: { action: string; entityId: string }) => l.action === 'SUBMIT' && l.entityId === requestId,
      );
      expect(submitEntry).toBeDefined();
    });

    it('login itself is recorded (logged outside the generic interceptor)', async () => {
      await tokenFor(fx.companyAAdmin.email);
      await queue.waitForIdle();

      const adminToken = await tokenFor(fx.companyAAdmin.email);
      await queue.waitForIdle();
      const res = await request(app.getHttpServer())
        .get('/activity-logs')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.body.data.items.some((l: { action: string }) => l.action === 'LOGIN')).toBe(true);
    });

    it('no route exists to update or delete a single log entry', async () => {
      await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const adminToken = await tokenFor(fx.companyAAdmin.email);
      const list = await request(app.getHttpServer())
        .get('/activity-logs')
        .set('Authorization', `Bearer ${adminToken}`);
      const logId = list.body.data.items[0].id;

      const patchRes = await request(app.getHttpServer())
        .patch(`/activity-logs/${logId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(patchRes.status).toBe(404);

      const deleteRes = await request(app.getHttpServer())
        .delete(`/activity-logs/${logId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(deleteRes.status).toBe(404);
    });

    it("Company A cannot see Company B's activity log", async () => {
      const superToken = await tokenFor(fx.superAdmin.email);
      await request(app.getHttpServer())
        .post('/departments')
        .set('Authorization', `Bearer ${superToken}`)
        .send({ name: 'Beta Ops 2', companyId: fx.companyB.id });
      await queue.waitForIdle();

      const companyAAdminToken = await tokenFor(fx.companyAAdmin.email);
      const res = await request(app.getHttpServer())
        .get('/activity-logs')
        .set('Authorization', `Bearer ${companyAAdminToken}`);
      expect(res.status).toBe(200);
      expect(
        res.body.data.items.some((l: { metadata?: { name?: string } }) => l.metadata?.name === 'Beta Ops 2'),
      ).toBe(false);
    });

    it('a DEPARTMENT_MEMBER only sees their own activity, even when asking for another actorId', async () => {
      await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const adminToken = await tokenFor(fx.companyAAdmin.email);
      await request(app.getHttpServer())
        .post('/departments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Admin-created dept' });
      await queue.waitForIdle();

      const memberToken = await tokenFor(fx.companyAMember.email);
      const res = await request(app.getHttpServer())
        .get(`/activity-logs?actorId=${fx.companyAAdmin.id}`)
        .set('Authorization', `Bearer ${memberToken}`);
      expect(res.status).toBe(200);
      expect(
        res.body.data.items.every((l: { actorId: string }) => l.actorId === fx.companyAMember.id),
      ).toBe(true);
    });

    it('purge is SUPER_ADMIN only', async () => {
      const adminToken = await tokenFor(fx.companyAAdmin.email);
      const blocked = await request(app.getHttpServer())
        .delete('/activity-logs/purge')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(blocked.status).toBe(403);

      const superToken = await tokenFor(fx.superAdmin.email);
      const allowed = await request(app.getHttpServer())
        .delete('/activity-logs/purge?days=0')
        .set('Authorization', `Bearer ${superToken}`);
      expect(allowed.status).toBe(200);
      expect(typeof allowed.body.data.deleted).toBe('number');
    });
  });
});
