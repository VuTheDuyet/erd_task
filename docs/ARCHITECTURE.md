# Cấu trúc thư mục & Roadmap theo Phase

Tài liệu thuộc **Phase 1**, tương ứng §16 (architecture) và §21 (development workflow).

## Cấu trúc thư mục

Modular monolith, workspace npm/pnpm gồm hai app và một package dùng chung, theo §16:

```
erd_task/
├── apps/
│   ├── web/                       # Next.js (App Router) + TypeScript + Tailwind + shadcn/ui
│   │   ├── app/
│   │   │   ├── (admin)/           # Admin Portal (Super Admin)
│   │   │   ├── (company)/         # Company Portal (Company Admin + Staff)
│   │   │   │   ├── dashboard/
│   │   │   │   ├── requests/
│   │   │   │   ├── calendar/
│   │   │   │   ├── departments/
│   │   │   │   ├── users/
│   │   │   │   ├── notifications/
│   │   │   │   └── profile/
│   │   │   ├── login/
│   │   │   └── layout.tsx
│   │   ├── components/
│   │   ├── lib/                   # api client, auth context, socket client
│   │   └── ...
│   │
│   └── api/                       # NestJS
│       └── src/
│           ├── auth/              # login, refresh, chấp nhận invitation, guards, decorators
│           ├── companies/
│           ├── departments/
│           ├── users/
│           ├── requests/          # requests, request_assignments, request_status_history
│           ├── messages/          # + message_mentions
│           ├── files/             # upload, cấp signed URL, storage abstraction
│           ├── notifications/     # + BullMQ producer/consumer
│           ├── activity/          # ghi log bất biến + API truy vấn
│           ├── calendar/          # time_entries + view lịch cá nhân
│           ├── common/            # guards, interceptors, filters, decorators, Prisma module
│           └── main.ts
│
├── packages/
│   └── shared/                    # types, zod schemas, enums, bảng phân quyền RBAC
│       └── src/
│           ├── enums/             # UserRole, RequestStatus, ProcessingStatus, ...
│           ├── schemas/           # zod schema cho request/response — nguồn chân lý cho validation
│           ├── permissions/       # can(role, action) — dùng chung cho cả 2 app
│           └── types/
│
├── prisma/
│   └── schema.prisma
│
├── docs/
│   ├── DATABASE_DESIGN.md
│   ├── AUTH_RBAC_TENANT_STRATEGY.md
│   └── ARCHITECTURE.md
│
├── package.json                   # workspace root
└── docker-compose.yml             # Postgres + Redis cho local dev
```

**Lý do chọn cấu trúc này:**
- `packages/shared` là nơi giữ cho bảng RBAC và các enum trạng thái không bị lệch pha giữa
  frontend và backend — cả hai cùng import một nguồn, thay vì mỗi bên tự chép lại bảng phân quyền.
- Module NestJS map 1:1 với các nhóm entity trong `docs/DATABASE_DESIGN.md`, nên "logic này nằm ở
  đâu" có thể trả lời được ngay từ ERD, không cần dò code.
- `common/` chứa các thành phần xuyên suốt liên quan tenant isolation (guards, Prisma middleware,
  decorators) được mô tả trong `docs/AUTH_RBAC_TENANT_STRATEGY.md` — đặt ở một nơi duy nhất, không
  lặp lại ở từng module.

## Roadmap theo Phase

**Phase 1 — Analysis & Architecture** *(tài liệu này)*
Thiết kế database + ERD, draft Prisma schema, chiến lược auth/RBAC/tenant, cấu trúc thư mục.
Điều kiện qua phase: người dùng phê duyệt trước khi bất kỳ dòng code ứng dụng nào được viết.

**Phase 2 — Foundation**
Dựng workspace (`apps/web`, `apps/api`, `packages/shared`), chạy Prisma migration từ schema đã
duyệt, auth Argon2 + JWT (login/refresh/logout), guard pipeline
(`JwtAuthGuard` → `RolesGuard` → `TenantGuard`) và Prisma middleware lọc theo tenant, CRUD
Company/Department/User theo đúng RBAC matrix, luồng chấp nhận invitation. Exit criteria: các test
cross-tenant và leo thang đặc quyền theo §22 pass trên các module này.

**Phase 3 — Core request features**
CRUD request (draft/submit/cancel/close), hệ thống hai trạng thái cùng
`request_status_history`, luồng "Nhận nhiệm vụ" và reassign (§7), bổ sung
partial-unique-index/CHECK constraint được ghi ở mục "Việc cần làm tiếp" của
`docs/DATABASE_DESIGN.md`. Exit criteria: toàn bộ vòng đời request được test đầy đủ, bao gồm
invariant "chỉ một main assignee".

**Phase 4 — Conversation, files, notifications**
Luồng tin nhắn theo từng request + mention, upload/đính kèm file với signed-URL download và
soft-delete cascade từ request, notification service + hàng đợi BullMQ/Redis nối với các sự kiện
ở §12, WebSocket gateway để đẩy tin nhắn/thông báo realtime.

**Phase 5 — Calendar, time tracking, dashboard**
Lịch cá nhân (request được gán, deadline, ngày nhận), timer start/stop + tổng hợp thời gian,
dashboard theo vai trò như §11 (Super Admin / Company Admin / Staff).

**Phase 6 — Hardening & tenant isolation tests**
Bộ test đầy đủ theo §22 trên **mọi** module (không chỉ phần nền tảng của Phase 2), rate limiting
trên toàn bộ endpoint nhạy cảm, rà soát độ phủ activity log, Postgres RLS như lớp phòng thủ thứ tư
(tuỳ chọn), kiểm thử hiệu năng/tải trên các index đã định nghĩa trong schema.

Mỗi phase kết thúc theo cùng một Definition of Done ở §24: đã hiện thực đúng yêu cầu, đã kiểm
chứng authorization + tenant isolation, đã xử lý validation/error handling, test pass, code sạch
— trước khi chuyển sang phase tiếp theo.
