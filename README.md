# ERD Task — Multi-Tenant Departmental Request & Task Management Platform

Modular monolith: `apps/api` (NestJS + Prisma + PostgreSQL), `apps/web` (Next.js App Router),
`packages/shared` (enums, RBAC permission table, shared HTTP types). See
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full folder structure and phase roadmap,
[docs/DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md) for the schema/ERD, and
[docs/AUTH_RBAC_TENANT_STRATEGY.md](docs/AUTH_RBAC_TENANT_STRATEGY.md) for the auth/tenant-isolation
design implemented in `apps/api/src/common`.

**Status: Phase 5 — Notification & Activity Log.** Auth, RBAC guards, tenant isolation,
Company/Department/User CRUD, the full Request lifecycle, in-request messaging + file attachments,
and now in-app + email notifications with an immutable activity log (both queue-backed) are
implemented. Calendar/time tracking and dashboard UI are later phases.

### Request lifecycle (Phase 3)

`POST /requests` creates a `DRAFT`. `POST /requests/:id/submit` moves it to `SUBMITTED` and sets
`processingStatus = NOT_RECEIVED`. A department member (or Company/Super Admin) claims it with
`POST /requests/:id/claim`, which sets `processingStatus = RECEIVED` and creates the main
`RequestAssignment`. From there `PATCH /requests/:id/processing-status` drives
`RECEIVED → IN_PROGRESS ⇄ WAITING_FOR_CLIENT → COMPLETED` (or `CANCELLED_BY_HANDLER`), and
`POST /requests/:id/reassign` hands the active assignment to another eligible member of the same
department. `POST /requests/:id/close` is only allowed once processing has reached a terminal
state. Every transition is validated against `apps/api/src/requests/request-transitions.ts` and
recorded in `request_status_history`. See `docs/AUTH_RBAC_TENANT_STRATEGY.md` and the RBAC table in
the Phase 3 plan for exactly who can call what.

### Messaging & files (Phase 4)

Every request has its own conversation thread. Only the requester, the current main assignee, or
an admin (`COMPANY_ADMIN`/`SUPER_ADMIN`) may post — anyone who can *see* the request (including a
`VIEWER`) can read it. A message needs content, at least one file, or both:

- `POST /requests/:requestId/messages` — multipart form, fields `content` (optional) and `files`
  (0+ files) — creates the message and any attached files in one step.
- `GET /requests/:requestId/messages` / `GET /requests/:requestId/messages/:id` — list / detail.
- `DELETE /messages/:id` — soft-delete, sender or admin only.
- `POST /requests/:requestId/files` and `POST /messages/:messageId/files` — attach a file directly
  to a request or to an existing message (multipart field `file`).
- `GET /requests/:requestId/files` — list a request's files (includes files attached via messages,
  since every `File` row carries both `requestId` and `messageId`).
- `GET /files/:id/download` — returns a **signed, time-limited URL** (never a public one), not the
  bytes directly. `DELETE /files/:id` — soft-delete, uploader or admin only.

File size and mime-type are enforced (`STORAGE_MAX_FILE_SIZE`, `STORAGE_ALLOWED_MIME_TYPES` in
`.env`) — over the limit is `413`, a disallowed type is `415`.

**Storage backend** is swappable via `STORAGE_DRIVER`:
- `local` (default here) — writes to `STORAGE_LOCAL_DIR` (`apps/api/storage/`, git-ignored) and
  issues its own HMAC-signed download URLs (`apps/api/src/files/storage/local-disk-storage.service.ts`).
  No external service needed — this is what's actually exercised by every test in this repo, since
  Docker wasn't available while building this phase.
  Real ones — same `IStorageService` contract, so `FilesService`/`MessagesService` never change:
- `minio` — talks to the `minio` service in `docker-compose.yml`. Start it with
  `docker compose up -d minio`, then set `STORAGE_DRIVER=minio` in `.env`
  (`MINIO_*` vars already default to that container's `minioadmin`/`minioadmin`). Covered by a
  mocked-SDK unit test (`minio-storage.service.spec.ts`) rather than a live integration test, since
  no MinIO server is reachable in this environment.
- `s3` isn't implemented as a separate class yet — pointing the real AWS S3 SDK at
  `STORAGE_DRIVER=minio`'s code path works as-is for any S3-compatible endpoint (MinIO's client
  library IS S3-compatible); a dedicated `s3-storage.service.ts` would only matter for
  AWS-specific auth (IAM roles) if that's ever needed.

### Notifications & activity log (Phase 5)

Events create an in-app `Notification` row immediately (visible via `GET /notifications` right
away) and separately queue the paired email — see `apps/api/src/notifications/notifications.service.ts`
for exactly who gets notified on each event (submit → the company's admins; claim → the requester;
reassign → the new assignee; a processing/request status change → requester + current assignee,
minus whoever triggered it; a new message → requester + assignee, minus the sender; `@mention` →
each mentioned user). Mentions are a structured `mentionedUserIds: string[]` field on
`POST /requests/:requestId/messages` (validated against the same company), not parsed from
`@name` text in the message body — see the Phase 5 plan for why.

- `GET /notifications` — own notifications, paginated, `?isRead=` filter.
- `PATCH /notifications/:id/read` / `POST /notifications/mark-all-read`.
- `GET /activity-logs` — `SUPER_ADMIN`/`COMPANY_ADMIN` see the whole company (optional
  `?actorId=`/`?entityType=` filters); every other role only ever sees their own actions, even if
  they pass a different `actorId`. Every authenticated, mutating (`POST`/`PATCH`/`PUT`/`DELETE`)
  request is logged automatically by a global interceptor
  (`apps/api/src/common/interceptors/activity-log.interceptor.ts`) — no per-endpoint wiring needed;
  `GET` requests aren't logged (too noisy to be useful as an audit trail). Login is the one
  exception, logged directly in `AuthService` since `/auth/login` is `@Public()` and has no
  `req.user` yet when the interceptor runs.
- **Immutable**: there is no route that updates or deletes a single log row. Old rows are only ever
  removed in bulk via `DELETE /activity-logs/purge` (`SUPER_ADMIN` only, defaults to
  `ACTIVITY_LOG_RETENTION_DAYS`) — a data-retention operation, not a way to edit history.

**Queue backend** is swappable via `QUEUE_DRIVER`, same pattern as `STORAGE_DRIVER`:
- `inline` (default here) — runs each job in-process (fire-and-forget, doesn't block the request)
  with real retry-and-exponential-backoff (`apps/api/src/queue/retry.util.ts`). No Redis needed —
  this is what every test in this repo actually exercises.
- `bullmq` — real `bullmq` + `ioredis`, connects via `REDIS_URL`. Not run against a live Redis in
  this environment (none available); covered by a unit test that mocks the `bullmq`/`ioredis` SDKs.

**Email backend** is swappable via `EMAIL_DRIVER`:
- `log` (default here) — renders the real EJS template (`apps/api/src/email/templates/*.ejs`) and
  logs it instead of sending, keeping every "sent" email in memory
  (`LogEmailService.sentEmails`) so dev/tests can inspect exactly what would have gone out.
- `smtp` — real `nodemailer` SMTP send, using `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASS`/
  `EMAIL_FROM`. Not run against a live SMTP server here; covered by a unit test that mocks
  `nodemailer`.

## Requirements

- Node.js 20+ and npm 10+
- PostgreSQL 14+ reachable locally (a native install or `docker compose up -d postgres` both work)
- Docker, **only if** you want real MinIO (`STORAGE_DRIVER=minio`) or real Redis/BullMQ
  (`QUEUE_DRIVER=bullmq`) instead of the local/inline defaults — everything works without Docker
  otherwise
- An SMTP server, **only if** you want real email delivery (`EMAIL_DRIVER=smtp`) instead of the
  `log` default

## Setup

```bash
npm install
cp .env.example .env
```

Edit `.env`: at minimum set `DATABASE_URL` (and `DATABASE_URL_TEST`, used only by the test suite —
point it at a **separate** database, never at your dev database) to a real Postgres connection
string, and replace the two JWT secret placeholders with random values, e.g.:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Create the two databases (adjust to your own Postgres user):

```bash
psql -U postgres -c "CREATE DATABASE erd_task_dev;"
psql -U postgres -c "CREATE DATABASE erd_task_test;"
```

Run migrations and seed dev data:

```bash
npm run db:migrate
npm run db:seed
```

## Running

```bash
npm run dev
```

Starts `apps/api` on `http://localhost:3001` (builds `packages/shared` first). For the frontend
scaffold:

```bash
cp apps/web/.env.local.example apps/web/.env.local
npm run dev --workspace=apps/web
```

`http://localhost:3000/login` is a minimal login form that calls the real API — everything past
that (dashboards, department/user management UI) is a later phase.

`GET /health` on the API is unauthenticated and returns `{"success":true,"data":{"status":"ok"}}`.

## Seeded accounts (dev only)

All seeded accounts share the password `Passw0rd!123` (see `prisma/seed.ts`):

| Role | Email | Company |
|---|---|---|
| SUPER_ADMIN | `super.admin@erd-task.dev` | — |
| COMPANY_ADMIN | `admin@acme-corp.dev` | Acme Corp |
| DEPARTMENT_MEMBER | `staff@acme-corp.dev` | Acme Corp / IT Support |
| VIEWER | `viewer@acme-corp.dev` | Acme Corp |

## Testing

```bash
npm test --workspace=apps/api
```

Runs the unit suite (Prisma tenant middleware, `TenantGuard`, the request transition tables, and
the storage layer — real filesystem I/O for the `local` driver, a mocked SDK for `minio`) followed
by the e2e suite, which boots the real Nest app against `DATABASE_URL_TEST`:

- `test/app.e2e-spec.ts` — Phase 2 foundation: cross-tenant → 404, insufficient role → 403,
  SUPER_ADMIN cross-tenant access → 200, missing/invalid token → 401, refresh rotation/reuse/logout.
- `test/requests.e2e-spec.ts` — Phase 3 request lifecycle, transitions, and assignment.
- `test/messages-files.e2e-spec.ts` — Phase 4: send/read/delete messages, role enforcement
  (VIEWER and uninvolved members blocked), cross-tenant 404 for both messages and files, a real
  upload → signed-URL → download round trip asserted byte-for-byte, `413`/`415` rejection, and
  files attached via a message also showing up in the request's file list.
- `test/notifications-activity.e2e-spec.ts` — Phase 5: the right (and only the right) people get
  notified for submit/claim/status-change/new-message/mention, the paired email actually renders
  (asserted against `LogEmailService.sentEmails`), mark-read/mark-all-read, cross-user 404 on
  someone else's notification, an activity log entry recorded per mutating action, no route can
  update/delete a single log row, cross-tenant activity log isolation, and non-admins seeing only
  their own activity even when asking for someone else's.

The e2e suite truncates and reseeds its own fixture data before every test, uses the `local`
storage driver pointed at a dedicated `apps/api/storage-test/` directory (cleaned up after the
run) and the `inline` queue driver, and runs serially (`--runInBand`) since all tests share one
database. Each test's `beforeEach` drains the queue (`InlineQueueService.waitForIdle()`) before
resetting the database — otherwise a fire-and-forget activity-log/notification job from the
previous test can still be mid-flight when the reset deletes the row it's about to reference. This
is also why `QueueModule`/`StorageModule`/`EmailModule` construct their driver instance through
Nest's DI (`InlineQueueService`/`LocalDiskStorageService`/`LogEmailService` as real providers, with
the `*_SERVICE` token's factory reusing that same instance) rather than `new`-ing it inside the
factory: two separate instances would mean whatever registers processors or records "sent" emails
is invisible to whatever a test injects directly to inspect them.

Run only one half with `npm run test:unit` or `npm run test:e2e` (both `--workspace=apps/api`).

## Known limitations

- **Password reset has no email channel yet.** `POST /auth/forgot-password` logs the raw reset
  token to the API console instead of emailing it (§12 lists email as a later notification
  channel). Copy the token from the server log to call `POST /auth/reset-password` locally.
- **JWT tokenVersion is checked against a live DB read on every request**, not a Redis cache as
  described as an optimization in `docs/AUTH_RBAC_TENANT_STRATEGY.md` §1. Correct, just not the
  fully optimized version — revisit if per-request latency becomes a concern.
- **User seat limits (`Company.maxUsers`)**: added during Phase 2 planning (not in the original
  Phase 1 schema) — Super Admin sets it per company; both Super Admin and Company Admin are capped
  by it when creating users in that company.
- **No OpenAPI/Postman collection yet.** Endpoints are documented here in prose (Messaging &
  files section above; see each `*.controller.ts` for exact routes/roles). Adding
  `@nestjs/swagger` would auto-generate one directly from the existing DTOs/decorators if wanted —
  not done yet since it wasn't part of what was scoped and approved for this phase's plan.
- **MinIO driver is untested against a live server** in this environment (no local Docker daemon)
  — it's covered by a unit test that mocks the `minio` SDK's calls, not a real upload. The `local`
  driver (default) is what every real upload/download in this repo's test suite actually exercises.
- **Message threading (`parentId`/replies) has no dedicated UI or reply-count endpoint yet** — the
  field and validation (parent must exist, same request, not deleted) are there; nothing surfaces
  a thread view. `MessageFilterDto.parentId` lets you list just the replies to one message.
- **BullMQ and SMTP drivers are untested against live servers** in this environment (no local
  Docker/Redis or SMTP creds) — both are covered by unit tests that mock their respective SDKs
  (`bullmq-queue.service.spec.ts`, `smtp-email.service.spec.ts`), same as the MinIO driver in
  Phase 4. The `inline`/`log` defaults are what every real request in this repo's test suite and
  manual smoke-testing actually exercises.
- **Activity log auto-logging is generic, not a precise before/after diff.** The global interceptor
  derives `action`/`entityType`/`entityId` from the HTTP method + URL path
  (`derive-activity.util.ts`) and stores the sanitized request body as `metadata` — it doesn't
  track which specific fields changed on an UPDATE. Precise diffing would need per-endpoint
  instrumentation, out of scope for a single generic interceptor.
- **No scheduled/cron purge for activity log retention.** `ACTIVITY_LOG_RETENTION_DAYS` is honored
  by `DELETE /activity-logs/purge` (`SUPER_ADMIN`), but nothing calls it automatically — there's no
  scheduler infrastructure in the repo yet. Wire it to an external cron (or an OS-level scheduled
  task) hitting that endpoint if automatic purging is needed.
