# ERD Task — Multi-Tenant Departmental Request & Task Management Platform

Modular monolith: `apps/api` (NestJS + Prisma + PostgreSQL), `apps/web` (Next.js App Router),
`packages/shared` (enums, RBAC permission table, shared HTTP types). See
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full folder structure and phase roadmap,
[docs/DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md) for the schema/ERD, and
[docs/AUTH_RBAC_TENANT_STRATEGY.md](docs/AUTH_RBAC_TENANT_STRATEGY.md) for the auth/tenant-isolation
design implemented in `apps/api/src/common`.

**Status: Phase 4 — Messaging & File Management.** Auth, RBAC guards, tenant isolation,
Company/Department/User CRUD, the full Request lifecycle, and in-request messaging + file
attachments (with a swappable storage backend) are implemented. Notification queue, calendar/time
tracking, and dashboard UI are later phases.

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

## Requirements

- Node.js 20+ and npm 10+
- PostgreSQL 14+ reachable locally (a native install or `docker compose up -d postgres` both work)
- Docker, **only if** you want real MinIO (`STORAGE_DRIVER=minio`) instead of the default `local`
  disk-backed storage driver — everything works without Docker otherwise
- Redis is **not** required yet — it's only wired up once a notification queue phase lands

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
that (dashboards, department/user management UI) is Phase 5+.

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

The e2e suite truncates and reseeds its own fixture data before every test, uses the `local`
storage driver pointed at a dedicated `apps/api/storage-test/` directory (cleaned up after the
run), and runs serially (`--runInBand`) since all tests share one database.

Run only one half with `npm run test:unit` or `npm run test:e2e` (both `--workspace=apps/api`).

## Known limitations

- **Password reset has no email channel yet.** `POST /auth/forgot-password` logs the raw reset
  token to the API console instead of emailing it (§12 lists email as a later notification
  channel). Copy the token from the server log to call `POST /auth/reset-password` locally.
- **No Redis/BullMQ yet** — notifications, and anything else queue-based, are a later phase.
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
