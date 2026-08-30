# ERD Task — Multi-Tenant Departmental Request & Task Management Platform

Modular monolith: `apps/api` (NestJS + Prisma + PostgreSQL), `apps/web` (Next.js App Router),
`packages/shared` (enums, RBAC permission table, shared HTTP types). See
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full folder structure and phase roadmap,
[docs/DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md) for the schema/ERD, and
[docs/AUTH_RBAC_TENANT_STRATEGY.md](docs/AUTH_RBAC_TENANT_STRATEGY.md) for the auth/tenant-isolation
design implemented in `apps/api/src/common`.

**Status: Phase 3 — Request Core.** Auth, RBAC guards, tenant isolation, Company/Department/User
CRUD, and the full Request lifecycle (draft/submit/cancel/close, the two independent status
machines, claim/reassign with a single active main assignee, and status history) are implemented.
Messages, files, notifications, and calendar are Phase 4+.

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

## Requirements

- Node.js 20+ and npm 10+
- PostgreSQL 14+ reachable locally (a native install or `docker compose up -d postgres` both work)
- Redis is **not** required yet — it's only wired up starting Phase 4 (notifications/BullMQ)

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

Runs the unit suite (`tenant.middleware.spec.ts` — verifies the Prisma tenant-filter middleware in
isolation) followed by the e2e suite (`test/app.e2e-spec.ts`), which boots the real Nest app against
`DATABASE_URL_TEST` and covers the mandatory Phase 2 cases: cross-tenant access → 404, insufficient
role → 403, SUPER_ADMIN cross-tenant access → 200, missing/invalid token → 401, and refresh-token
rotation/reuse/logout → 401. The e2e suite truncates and reseeds its own fixture data before every
test, and runs serially (`--runInBand`) since all tests share one database.

Run only one half with `npm run test:unit` or `npm run test:e2e` (both `--workspace=apps/api`).

## Known limitations (Phase 2 scope)

- **Password reset has no email channel yet.** `POST /auth/forgot-password` logs the raw reset
  token to the API console instead of emailing it (§12 lists email as a later notification
  channel). Copy the token from the server log to call `POST /auth/reset-password` locally.
- **No Redis/BullMQ yet** — notifications, and anything else queue-based, start in Phase 4.
- **JWT tokenVersion is checked against a live DB read on every request**, not a Redis cache as
  described as an optimization in `docs/AUTH_RBAC_TENANT_STRATEGY.md` §1. Correct, just not the
  fully optimized version — revisit if per-request latency becomes a concern.
- **User seat limits (`Company.maxUsers`)**: added during Phase 2 planning (not in the original
  Phase 1 schema) — Super Admin sets it per company; both Super Admin and Company Admin are capped
  by it when creating users in that company.
