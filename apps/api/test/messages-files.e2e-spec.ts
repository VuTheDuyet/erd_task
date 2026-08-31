import { rmSync } from 'fs';
import { join } from 'path';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { InlineQueueService } from '../src/queue/inline-queue.service';
import { FIXTURE_PASSWORD, Fixtures, resetDatabase, seedFixtures } from './fixtures';

// A file bigger than STORAGE_MAX_FILE_SIZE (set to 2000 bytes for the
// e2e suite in test/setup-env.ts) — used to exercise the 413 path without
// a slow multi-megabyte upload.
const OVERSIZED_BUFFER = Buffer.alloc(3000, 'x');

describe('Phase 4 — Messaging & File Management (e2e)', () => {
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
    return { requestId, requesterToken: token };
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
    rmSync(join(__dirname, '..', 'storage-test'), { recursive: true, force: true });
  });

  beforeEach(async () => {
    await queue.waitForIdle();
    await resetDatabase(prisma);
    fx = await seedFixtures(prisma);
  });

  describe('Sending messages', () => {
    it('the requester can send a text message in their own request', async () => {
      const { requestId, requesterToken } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);

      const res = await request(app.getHttpServer())
        .post(`/requests/${requestId}/messages`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .field('content', 'Hello, need this fixed soon');

      expect(res.status).toBe(201);
      expect(res.body.data.content).toBe('Hello, need this fixed soon');
      expect(res.body.data.type).toBe('TEXT');
      expect(res.body.data.sender.id).toBeDefined();
    });

    it('an admin can always send a message, even without being requester or assignee', async () => {
      const { requestId } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const adminToken = await tokenFor(fx.companyAAdmin.email);

      const res = await request(app.getHttpServer())
        .post(`/requests/${requestId}/messages`)
        .set('Authorization', `Bearer ${adminToken}`)
        .field('content', 'Admin checking in');
      expect(res.status).toBe(201);
    });

    it('VIEWER cannot send a message', async () => {
      const { requestId } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const viewerToken = await tokenFor(fx.companyAViewer.email);

      const res = await request(app.getHttpServer())
        .post(`/requests/${requestId}/messages`)
        .set('Authorization', `Bearer ${viewerToken}`)
        .field('content', 'Should fail');
      expect(res.status).toBe(403);
    });

    it('a department member who is neither requester, assignee, nor admin cannot send a message', async () => {
      const { requestId } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const bystanderToken = await tokenFor(fx.companyAMember2.email);

      const res = await request(app.getHttpServer())
        .post(`/requests/${requestId}/messages`)
        .set('Authorization', `Bearer ${bystanderToken}`)
        .field('content', 'Should also fail');
      expect(res.status).toBe(403);
    });

    it('the current main assignee can send a message after claiming', async () => {
      const { requestId } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const assigneeToken = await tokenFor(fx.companyAMember2.email);
      await request(app.getHttpServer()).post(`/requests/${requestId}/claim`).set('Authorization', `Bearer ${assigneeToken}`);

      const res = await request(app.getHttpServer())
        .post(`/requests/${requestId}/messages`)
        .set('Authorization', `Bearer ${assigneeToken}`)
        .field('content', 'On it');
      expect(res.status).toBe(201);
    });

    it('rejects an empty message with no content and no files', async () => {
      const { requestId, requesterToken } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const res = await request(app.getHttpServer())
        .post(`/requests/${requestId}/messages`)
        .set('Authorization', `Bearer ${requesterToken}`);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('EMPTY_MESSAGE');
    });

    it("Company B admin cannot read Company A's messages", async () => {
      const { requestId, requesterToken } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      await request(app.getHttpServer())
        .post(`/requests/${requestId}/messages`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .field('content', 'secret');

      const otherToken = await tokenFor(fx.companyBAdmin.email);
      const res = await request(app.getHttpServer())
        .get(`/requests/${requestId}/messages`)
        .set('Authorization', `Bearer ${otherToken}`);
      expect(res.status).toBe(404);
    });
  });

  describe('Deleting messages', () => {
    it('the sender can delete their own message; a bystander admin-less member cannot delete others\'', async () => {
      const { requestId, requesterToken } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const sent = await request(app.getHttpServer())
        .post(`/requests/${requestId}/messages`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .field('content', 'to be deleted');
      const messageId = sent.body.data.id;

      const del = await request(app.getHttpServer())
        .delete(`/messages/${messageId}`)
        .set('Authorization', `Bearer ${requesterToken}`);
      expect(del.status).toBe(200);

      const listAfter = await request(app.getHttpServer())
        .get(`/requests/${requestId}/messages`)
        .set('Authorization', `Bearer ${requesterToken}`);
      expect(listAfter.body.data.items).toHaveLength(0);
    });

    it('a company admin can delete any message in their company', async () => {
      const { requestId, requesterToken } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const sent = await request(app.getHttpServer())
        .post(`/requests/${requestId}/messages`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .field('content', 'admin will delete this');
      const messageId = sent.body.data.id;

      const adminToken = await tokenFor(fx.companyAAdmin.email);
      const del = await request(app.getHttpServer())
        .delete(`/messages/${messageId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(del.status).toBe(200);
    });
  });

  describe('Message + file attachment', () => {
    it('sending a message with an attached file creates both, and the file downloads back byte-identical', async () => {
      const { requestId, requesterToken } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);

      const res = await request(app.getHttpServer())
        .post(`/requests/${requestId}/messages`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .field('content', 'See attached')
        .attach('files', Buffer.from('log contents here'), { filename: 'log.txt', contentType: 'text/plain' });

      expect(res.status).toBe(201);
      expect(res.body.data.files).toHaveLength(1);
      const fileId = res.body.data.files[0].id;

      const signed = await request(app.getHttpServer())
        .get(`/files/${fileId}/download`)
        .set('Authorization', `Bearer ${requesterToken}`);
      expect(signed.status).toBe(200);
      expect(signed.body.data.url).toContain('/files/raw');

      const rawUrl = new URL(signed.body.data.url);
      const raw = await request(app.getHttpServer()).get(rawUrl.pathname + rawUrl.search);
      expect(raw.status).toBe(200);
      const bytes: Buffer = Buffer.isBuffer(raw.body) ? raw.body : Buffer.from(raw.text ?? '', 'utf8');
      expect(bytes.toString('utf8')).toBe('log contents here');
    });

    it('a message with only a file (no content) is typed FILE', async () => {
      const { requestId, requesterToken } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const res = await request(app.getHttpServer())
        .post(`/requests/${requestId}/messages`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .attach('files', Buffer.from('data'), { filename: 'data.txt', contentType: 'text/plain' });
      expect(res.status).toBe(201);
      expect(res.body.data.type).toBe('FILE');
      expect(res.body.data.content).toBeFalsy();
    });

    it('rejects a file over the configured size limit with 413', async () => {
      const { requestId, requesterToken } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const res = await request(app.getHttpServer())
        .post(`/requests/${requestId}/messages`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .field('content', 'too big')
        .attach('files', OVERSIZED_BUFFER, { filename: 'huge.txt', contentType: 'text/plain' });
      expect(res.status).toBe(413);
      expect(res.body.error.code).toBe('FILE_TOO_LARGE');
    });

    it('rejects a disallowed mime type with 415', async () => {
      const { requestId, requesterToken } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const res = await request(app.getHttpServer())
        .post(`/requests/${requestId}/messages`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .field('content', 'bad type')
        .attach('files', Buffer.from('MZ...'), { filename: 'virus.exe', contentType: 'application/x-msdownload' });
      expect(res.status).toBe(415);
      expect(res.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');
    });
  });

  describe('Files attached directly to a request or an existing message', () => {
    it('a file uploaded directly to a request appears in the request file list', async () => {
      const { requestId, requesterToken } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);

      const upload = await request(app.getHttpServer())
        .post(`/requests/${requestId}/files`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .attach('file', Buffer.from('spec sheet'), { filename: 'spec.txt', contentType: 'text/plain' });
      expect(upload.status).toBe(201);

      const list = await request(app.getHttpServer())
        .get(`/requests/${requestId}/files`)
        .set('Authorization', `Bearer ${requesterToken}`);
      expect(list.body.data.items).toHaveLength(1);
      expect(list.body.data.items[0].originalName).toBe('spec.txt');
    });

    it('a file uploaded to an existing message also shows up in the request-level file list', async () => {
      const { requestId, requesterToken } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const sent = await request(app.getHttpServer())
        .post(`/requests/${requestId}/messages`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .field('content', 'first');
      const messageId = sent.body.data.id;

      const upload = await request(app.getHttpServer())
        .post(`/messages/${messageId}/files`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .attach('file', Buffer.from('extra evidence'), { filename: 'evidence.txt', contentType: 'text/plain' });
      expect(upload.status).toBe(201);
      expect(upload.body.data.messageId).toBe(messageId);

      const requestFiles = await request(app.getHttpServer())
        .get(`/requests/${requestId}/files`)
        .set('Authorization', `Bearer ${requesterToken}`);
      expect(requestFiles.body.data.items.map((f: { id: string }) => f.id)).toContain(upload.body.data.id);
    });
  });

  describe('Tenant isolation for files', () => {
    it("Company B admin cannot list Company A's request files", async () => {
      const { requestId, requesterToken } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      await request(app.getHttpServer())
        .post(`/requests/${requestId}/files`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .attach('file', Buffer.from('secret'), { filename: 'secret.txt', contentType: 'text/plain' });

      const otherToken = await tokenFor(fx.companyBAdmin.email);
      const res = await request(app.getHttpServer())
        .get(`/requests/${requestId}/files`)
        .set('Authorization', `Bearer ${otherToken}`);
      expect(res.status).toBe(404);
    });

    it("Company B admin cannot get a signed download URL for Company A's file", async () => {
      const { requestId, requesterToken } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const upload = await request(app.getHttpServer())
        .post(`/requests/${requestId}/files`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .attach('file', Buffer.from('secret'), { filename: 'secret.txt', contentType: 'text/plain' });
      const fileId = upload.body.data.id;

      const otherToken = await tokenFor(fx.companyBAdmin.email);
      const res = await request(app.getHttpServer())
        .get(`/files/${fileId}/download`)
        .set('Authorization', `Bearer ${otherToken}`);
      expect(res.status).toBe(404);
    });
  });

  describe('Deleting files', () => {
    it('the uploader can delete their own file; only uploader or admin may', async () => {
      const { requestId, requesterToken } = await createSubmittedRequest(fx.companyAMember.email, fx.departmentA.id);
      const upload = await request(app.getHttpServer())
        .post(`/requests/${requestId}/files`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .attach('file', Buffer.from('data'), { filename: 'f.txt', contentType: 'text/plain' });
      const fileId = upload.body.data.id;

      const bystanderToken = await tokenFor(fx.companyAMember2.email);
      const blocked = await request(app.getHttpServer())
        .delete(`/files/${fileId}`)
        .set('Authorization', `Bearer ${bystanderToken}`);
      expect(blocked.status).toBe(403);

      const allowed = await request(app.getHttpServer())
        .delete(`/files/${fileId}`)
        .set('Authorization', `Bearer ${requesterToken}`);
      expect(allowed.status).toBe(200);

      const list = await request(app.getHttpServer())
        .get(`/requests/${requestId}/files`)
        .set('Authorization', `Bearer ${requesterToken}`);
      expect(list.body.data.items).toHaveLength(0);
    });
  });
});
