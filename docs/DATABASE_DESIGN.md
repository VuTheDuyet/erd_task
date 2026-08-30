# Thiết kế Cơ sở dữ liệu (Database Design)

Tài liệu thuộc **Phase 1**. Đi kèm với [`prisma/schema.prisma`](../prisma/schema.prisma) — schema
là nguồn chân lý (source of truth) cho chi tiết từng cột; tài liệu này giải thích các entity, mối
quan hệ giữa chúng, và lý do đứng sau các quyết định thiết kế không thể suy ra chỉ từ schema.

## ERD (Mermaid)

```mermaid
erDiagram
    COMPANY ||--o{ USER : "employs"
    COMPANY ||--o{ DEPARTMENT : "owns"
    COMPANY ||--o{ REQUEST : "scopes"
    COMPANY ||--o{ FILE : "scopes"
    COMPANY ||--o{ INVITATION : "scopes"
    COMPANY ||--o{ ACTIVITY_LOG : "scopes"
    COMPANY ||--o{ NOTIFICATION : "scopes"

    DEPARTMENT ||--o{ DEPARTMENT_MEMBER : "has"
    USER ||--o{ DEPARTMENT_MEMBER : "belongs to"
    DEPARTMENT ||--o{ REQUEST : "receives"

    USER ||--o{ REQUEST : "creates (requester)"
    REQUEST ||--o{ REQUEST_ASSIGNMENT : "has"
    USER ||--o{ REQUEST_ASSIGNMENT : "assigned to"
    REQUEST ||--o{ REQUEST_STATUS_HISTORY : "logs"
    USER ||--o{ REQUEST_STATUS_HISTORY : "authors"

    REQUEST ||--o{ MESSAGE : "contains"
    USER ||--o{ MESSAGE : "sends"
    MESSAGE ||--o{ MESSAGE_MENTION : "has"
    USER ||--o{ MESSAGE_MENTION : "is mentioned in"

    REQUEST ||--o{ FILE : "attached to"
    MESSAGE ||--o{ FILE : "attached to"
    USER ||--o{ FILE : "uploads"

    USER ||--o{ NOTIFICATION : "receives"
    USER ||--o{ ACTIVITY_LOG : "performs"

    REQUEST ||--o{ TIME_ENTRY : "tracked on"
    USER ||--o{ TIME_ENTRY : "logs"

    USER ||--o{ REFRESH_TOKEN : "holds"
    USER ||--o{ INVITATION : "sends"
    DEPARTMENT ||--o{ INVITATION : "targets"
```

## Danh sách entities

| # | Entity | Vai trò |
|---|---|---|
| 1 | `Company` | Gốc của tenant (tenant root) |
| 2 | `User` | Tài khoản người dùng, gắn `role` + `companyId` |
| 3 | `Department` | Phòng ban thuộc một `Company` |
| 4 | `DepartmentMember` | Bảng trung gian User ↔ Department (many-to-many) |
| 5 | `Request` | Yêu cầu/task — entity trung tâm |
| 6 | `RequestAssignment` | Người xử lý chính + người tham gia của một `Request` |
| 7 | `RequestStatusHistory` | Lịch sử thay đổi của cả hai loại trạng thái |
| 8 | `Message` | Tin nhắn trong luồng hội thoại của một `Request` |
| 9 | `MessageMention` | Lượt @mention trong một `Message` |
| 10 | `File` | File đính kèm (trên `Request` hoặc `Message`) |
| 11 | `Notification` | Thông báo in-app cho từng `User` |
| 12 | `ActivityLog` | Nhật ký hoạt động bất biến (immutable) |
| 13 | `TimeEntry` | Phiên bấm giờ xử lý (time tracking) trên một `Request` |
| 14 | `RefreshToken` | Refresh token đã hash, phục vụ phiên đăng nhập |
| 15 | `Invitation` | Lời mời tham gia công ty/phòng ban |

## Mô tả entity & lý do thiết kế

### Company (gốc tenant)
Mọi bảng thuộc về tenant đều truy vết được về `Company` qua `company_id`. Riêng `SUPER_ADMIN` có
`company_id = null` — vì Super Admin không phải thành viên của một tenant nào, mà đứng trên ranh
giới tenant để quản lý toàn hệ thống. Đây là ngoại lệ duy nhất, có chủ đích, cho quy tắc "mọi user
đều thuộc một company" — và chính vì vậy mọi điều kiện kiểm tra tenant phải viết dưới dạng
`role === SUPER_ADMIN OR resource.company_id === token.company_id`, không bao giờ được so sánh
bằng đơn thuần.

### User
Lưu `role` (4 vai trò theo §4 spec) và `company_id`. Mật khẩu lưu dưới dạng hash Argon2id, không
thể đảo ngược. Áp dụng soft-delete (`deleted_at`) thay vì xoá cứng, để lịch sử, tin nhắn, activity
log tham chiếu đến user vẫn còn nguyên vẹn sau khi user bị vô hiệu hoá.

### Department / DepartmentMember
Một phòng ban thuộc đúng một công ty. Quan hệ thành viên là many-to-many thông qua
`DepartmentMember`, bảng này còn mang cờ `can_receive` — một thành viên có thể được thêm vào phòng
ban chỉ để xem (visibility) mà không được phép nhận xử lý request, khớp với yêu cầu "nếu được cho
phép" ở §4.3.

### Request
Entity trung tâm, và là nơi tồn tại song song **hai state machine độc lập**:

- `request_status` (DRAFT → SUBMITTED → CANCELLED/CLOSED) — do người gửi yêu cầu (requester) kiểm
  soát.
- `processing_status` (NOT_RECEIVED → RECEIVED → IN_PROGRESS → ... → COMPLETED/CANCELLED_BY_HANDLER)
  — do phía phòng ban/người xử lý kiểm soát.

Hai trạng thái được tách thành hai cột riêng trên cùng một dòng (thay vì gộp thành một state
machine duy nhất) vì chúng thay đổi theo hai trigger khác nhau, do hai nhóm actor khác nhau chỉnh
sửa, và — theo §6 — `processing_status` **bắt buộc phải là `null`** khi request còn ở trạng thái
DRAFT. Việc tách cột biến ràng buộc này thành một invariant đơn giản, thay vì phải liệt kê tổ hợp
trạng thái phức tạp.

`company_id` được **denormalize** lên `Request` (ngoài `department_id`, mà `Department` cha của nó
cũng đã có `company_id`) để mọi truy vấn theo tenant trên bảng `requests` — bảng nóng nhất hệ thống
— lọc được trực tiếp trên một cột có index của chính dòng dữ liệu đó, không cần join, và không phụ
thuộc vào việc quan hệ `department` có được load đúng hay không. Giá trị này được set một lần duy
nhất khi tạo request (lấy từ `company_id` của `department`) và không bao giờ đổi khác đi, nên không
thể bị "giả mạo" để trỏ sang department của tenant khác — vì service layer đã kiểm tra
`department.company_id === actor.company_id` ngay tại thời điểm tạo request.

### RequestAssignment
Biểu diễn cả main assignee lẫn các participant (§7) bằng các dòng trong cùng một bảng, phân biệt
qua cờ `is_main_assignee`. Ràng buộc "chỉ có một main assignee" là một invariant nghiệp vụ, **chưa**
được ép buộc ở tầng database trong bản draft này — xem mục [Việc cần làm tiếp](#việc-cần-làm-tiếp).

### RequestStatusHistory
Một bảng append-only duy nhất cho **cả hai** chiều trạng thái, phân biệt bằng `status_type`. Lưu
lịch sử thành bảng riêng, bất biến (không update, không xoá) thay vì suy diễn từ `updated_at` là
điều khiến yêu cầu "phải ghi lại đầy đủ lịch sử của cả hai loại trạng thái" (§6) thực sự kiểm chứng
được (auditable).

### Message / MessageMention
Một message thuộc đúng một luồng hội thoại của một `Request` (§8). Mention được lưu bằng bảng trung
gian thay vì parse text, để một lượt mention luôn trỏ đến một user thật, hợp lệ trong cùng tenant,
và có thể dùng trực tiếp để bắn notification mà không cần parse lại nội dung tin nhắn.

### File
Có thể gắn vào một `Request`, một `Message`, hoặc (thông qua `company_id`) tồn tại độc lập trong
lúc đang upload trước khi được gắn vào. `company_id` được lưu trực tiếp trên `File` (không suy ra
qua request/message) để việc kiểm tra quyền và đặt namespace cho storage key không cần join — cùng
lý do như với `Request.company_id` ở trên. Áp dụng soft-delete; khi một request bị soft-delete,
các file liên quan cũng được soft-delete theo ở tầng service (§9).

### Notification
Thiết kế tổng quát có chủ đích: một cột `type` + payload `data` dạng JSON, thay vì mỗi loại thông
báo một cột riêng. Các loại thông báo mới (§12) được thêm vào mà không cần migration — đổi lại,
hình dạng của `data` được ép kiểu ở tầng ứng dụng (zod schema trong `packages/shared`, khoá theo
`type`) thay vì ở tầng database.

### ActivityLog
Append-only, bất biến (§13). `actor_id` và `company_id` đều nullable để có thể ghi log cho các sự
kiện do hệ thống khởi tạo, hoặc các sự kiện trước khi có tenant (ví dụ: tạo công ty mới, do
`SUPER_ADMIN` với `company_id = null` thực hiện).

### TimeEntry
Mỗi dòng ứng với một chu kỳ start/stop (§10). `duration_seconds` được lưu trực tiếp (không tính lại
lúc đọc) để một phiên đã kết thúc giữ nguyên thời lượng chính xác dù có lệch múi giờ/đồng hồ, và
không cần tính lại khi làm báo cáo.

### RefreshToken / Invitation
Bảng phụ trợ cho auth (§18): refresh token được lưu dưới dạng hash và xoay vòng (rotate) sau mỗi
lần dùng; invitation mang token đã hash kèm thời hạn, có thể gán sẵn phòng ban và vai trò để việc
chấp nhận lời mời là một bước atomic duy nhất.

## Các quyết định quan trọng

### 1. Vì sao denormalize `company_id`
Đặt `company_id` trực tiếp trên các bảng "nóng" (`Request`, `File`, và các bảng scope theo tenant
khác) thay vì chỉ suy ra qua join, để:
- Mọi truy vấn tenant-scoped lọc được trên một cột có index của chính dòng dữ liệu, không cần join.
- Middleware Prisma tự động chèn điều kiện `company_id` (xem
  `docs/AUTH_RBAC_TENANT_STRATEGY.md`) hoạt động thống nhất trên mọi bảng, không phụ thuộc độ sâu
  quan hệ.
- Giảm rủi ro: nếu một service quên `include` quan hệ cha để lấy `company_id`, dữ liệu vẫn không
  thể lộ sang tenant khác vì cột đã có sẵn ngay trên dòng đó.

### 2. Vì sao tách 2 cột status
Đã giải thích ở phần "Request" phía trên: hai trigger khác nhau, hai actor khác nhau, và ràng buộc
"processing_status phải null khi DRAFT" trở thành một điều kiện đơn giản thay vì một danh sách tổ
hợp trạng thái.

### 3. Ranh giới soft-delete
- **Có soft-delete** (`deleted_at`): `Company`, `User`, `Department`, `Request`, `Message`, `File`
  — vì lịch sử/tham chiếu đến các entity này vẫn cần giữ lại sau khi "xoá".
- **Không soft-delete** (hard-delete hoặc append-only): `DepartmentMember`, `RequestAssignment`,
  `RequestStatusHistory`, `ActivityLog`, `Notification`, `MessageMention` — vì "membership đã bị
  xoá mềm" hoặc "assignment đã bị xoá mềm" không phải là một trạng thái có ý nghĩa nghiệp vụ; các
  bảng log/join này hoặc bị xoá cứng hoặc giữ vĩnh viễn (append-only).

### 4. Cách xử lý main assignee
`RequestAssignment.is_main_assignee = true` đánh dấu người xử lý chính. Việc đảm bảo "tại một thời
điểm chỉ có đúng một main assignee đang hoạt động" được xử lý ở tầng service (trong một transaction
duy nhất: gỡ cờ của assignee cũ, gán cờ cho assignee mới) — xem chi tiết ở mục tiếp theo.

### 5. Time entries & Calendar
`TimeEntry` lưu độc lập với `Request` qua `request_id` + `user_id`, không gắn cứng vào
`RequestAssignment` — vì một user có thể ghi nhận thời gian xử lý ngay cả khi không còn là main
assignee hiện tại (ví dụ: đã từng xử lý, sau đó bị reassign). Lịch cá nhân (personal calendar)
không cần bảng riêng ở Phase 1: nó là một **view tổng hợp** truy vấn trên `Request` (theo
`deadline`, `received_at`) và `RequestAssignment` (theo user hiện đang được gán) — tránh trùng lặp
dữ liệu.

## Chuẩn dùng chung
- **UUID cho mọi primary key** (§17) — tránh việc ID tuần tự bị dò/liệt kê (một vector tấn công
  IDOR), đồng thời cho phép sinh ID phía client trước khi insert nếu cần sau này.
- **Timestamps theo UTC** — dùng kiểu `timestamptz` của Postgres (Prisma `DateTime` mặc định map
  sang kiểu này), việc quy đổi sang giờ địa phương của user là việc của tầng hiển thị (frontend).
- **snake_case trong database, camelCase trong Prisma Client** — mọi field dùng `@map`/`@@map`, để
  SQL, migration, và các raw query/RLS policy sau này đọc tự nhiên, trong khi client TypeScript
  sinh ra vẫn idiomatic.

## Việc cần làm tiếp
*(không chặn việc duyệt Phase 1, nhưng cần lưu ý cho Phase 3/6)*

- **Một main assignee duy nhất.** Prisma schema language chưa hỗ trợ partial unique index
  (`UNIQUE (request_id) WHERE is_main_assignee AND unassigned_at IS NULL`). Kế hoạch: ép buộc bằng
  transaction ở `RequestsService` khi reassign (gỡ dòng cũ, gán dòng mới, trong cùng
  `$transaction`), và bổ sung partial unique index bằng raw-SQL migration ở Phase 3 như lớp bảo vệ
  thứ hai.
- **Ràng buộc `processing_status IS NULL WHEN request_status = 'DRAFT'`** — ép buộc ở tầng service
  khi ghi; có thể bổ sung `CHECK` constraint bằng raw migration khi luồng ghi đã ổn định.
- **Postgres RLS** — theo §14 là tuỳ chọn/làm sau. Không nằm trong bản draft này; xem lại ở Phase 6
  (hardening) sau khi middleware Prisma lọc theo tenant (xem
  `docs/AUTH_RBAC_TENANT_STRATEGY.md`) đã được kiểm chứng qua test.
