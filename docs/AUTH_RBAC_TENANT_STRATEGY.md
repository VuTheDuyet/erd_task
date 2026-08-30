# Chiến lược Auth, RBAC & Tenant Isolation

Tài liệu thuộc **Phase 1**. Hiện thực hoá yêu cầu ở §14 và §18: mọi request đều phải đi qua đủ 5
bước Authentication → Identity → Role → Tenant membership → Resource ownership, theo đúng thứ tự
đó, và tenant isolation phải được ép buộc ở **cả** Backend lẫn Database — không bao giờ chỉ dựa vào
frontend.

## 1. Authentication

- **Lưu mật khẩu**: Argon2id (package `argon2`), không thể đảo ngược, không bao giờ ghi log.
- **Access token**: JWT, thời hạn ngắn (15 phút), ký bằng secret phía server
  (`JWT_ACCESS_SECRET`). Payload cố tình tối giản, được xem như một **bản cache** của identity chứ
  không phải nguồn chân lý:
  ```json
  { "sub": "<userId>", "role": "<UserRole>", "companyId": "<uuid|null>", "tokenVersion": 0 }
  ```
- **Refresh token**: chuỗi ngẫu nhiên opaque, thời hạn 7–30 ngày, lưu ở server trong bảng
  `refresh_tokens` **chỉ dưới dạng hash** (giống cách xử lý mật khẩu). Xoay vòng (rotate) mỗi lần
  dùng (dòng cũ bị revoke, dòng mới được cấp), để việc phát lại (replay) một refresh token đã bị
  đánh cắp có thể phát hiện được — nếu một token đã bị revoke mà vẫn được dùng lại, toàn bộ "họ"
  token (token family) của user đó sẽ bị revoke.
- **`tokenVersion`**: tăng lên mỗi khi đổi mật khẩu, bị buộc đăng xuất, hoặc tài khoản bị vô hiệu
  hoá; được so sánh với giá trị hiện tại của user mỗi lần verify access token, nhờ đó một access
  token bị lộ có thể bị vô hiệu hoá trước khi hết hạn 15 phút, mà không cần một blocklist riêng.
- Endpoint login và refresh đều được rate-limit (`@nestjs/throttler`) theo §18.

## 2. Identity & Role — pipeline xử lý request

Mọi request đã xác thực đều đi qua các guard theo đúng thứ tự cố định sau, mỗi guard là một
NestJS guard riêng biệt để lỗi có thể quy trách nhiệm rõ ràng và test độc lập:

```
Request
  → JwtAuthGuard        (Authentication: JWT hợp lệ, chưa hết hạn, tokenVersion còn khớp → req.user)
  → RolesGuard           (Role: req.user.role ∈ @Roles(...) khai báo trên handler)
  → TenantGuard          (Tenant membership: req.user.companyId khớp với tenant của resource)
  → (tầng service)       (Resource ownership: assignee / participant / requester / thành viên phòng ban)
  → Controller handler
```

- **`JwtAuthGuard`** verify token, đồng thời kiểm tra lại user còn `is_active` và chưa bị
  soft-delete (tránh phải query DB mỗi request bằng cách cache Redis TTL ngắn cho
  `{isActive, tokenVersion, companyId}` theo `userId`, invalidate ngay khi có thay đổi liên quan
  đến user).
- **`@Roles(UserRole.COMPANY_ADMIN, UserRole.SUPER_ADMIN)`** decorator + `RolesGuard` — kiểm tra
  allowlist thuần tuý dựa trên `req.user.role`. `SUPER_ADMIN` **không bao giờ** được ngầm định cho
  phép do bỏ sót; mọi danh sách `@Roles(...)` cần cho phép Super Admin đều phải liệt kê tường minh,
  để người review chỉ cần đọc decorator là biết ai được truy cập, không cần dò một luật ngầm
  "super admin bypass mọi thứ" nằm rải rác đâu đó.
- **`TenantGuard`** đọc `companyId` từ route (path param, hoặc resolve nhẹ cho resource lồng nhau,
  ví dụ `messageId → request.companyId`) và so sánh với `req.user.companyId`, **trừ** trường hợp
  `req.user.role === SUPER_ADMIN` (`companyId = null`) — trường hợp này được cho qua tường minh,
  đây là ngoại lệ có chủ đích **duy nhất** trong toàn bộ pipeline, và chỉ tồn tại ở đúng một chỗ.
- **Resource ownership** (assignee / participant / requester / "user này có phải thành viên của
  phòng ban đích không") **không** phải một guard tổng quát — vì mỗi resource có luật riêng, khó
  tổng quát hoá an toàn. Nó được ép buộc bằng điều kiện `WHERE` tường minh ngay trong
  service/repository (xem mục 4), để câu query lấy dữ liệu **chính là** câu query kiểm tra quyền —
  không tồn tại khoảng hở giữa "đã load dữ liệu" và "đã kiểm tra quyền".

## 3. RBAC matrix (tóm tắt — xem chi tiết đầy đủ ở §4 spec)

| Hành động | SUPER_ADMIN | COMPANY_ADMIN | DEPARTMENT_MEMBER | VIEWER |
|---|---|---|---|---|
| Quản lý companies | ✅ | ❌ | ❌ | ❌ |
| Quản lý phòng ban/user trong công ty mình | ✅ | ✅ | ❌ | ❌ |
| Tạo request | ✅ | ✅ | ✅ | ❌ |
| Xem request (của mình/được gán/của phòng ban, theo luật) | ✅ (mọi tenant) | ✅ (toàn bộ trong công ty) | ✅ (theo phạm vi) | ✅ (theo phạm vi, chỉ đọc) |
| Đổi `processing_status` | ✅ | ✅ | ✅ (nếu là assignee) | ❌ |
| Gửi tin nhắn | ✅ | ✅ | ✅ (nếu là participant) | ❌ |

Được cài đặt thành một hàm thuần (pure function) `can(role, action)` nhỏ trong `packages/shared`,
để frontend và backend cùng tham chiếu một bảng phân quyền duy nhất thay vì mỗi bên tự chép lại.
Bản trên frontend chỉ phục vụ UX (ẩn nút mà user không dùng được); việc kiểm tra ở guard/service
phía backend mới là lớp ép buộc thật sự, và **không bao giờ** bị bỏ qua dựa trên những gì frontend
gửi lên.

## 4. Tenant isolation — 3 lớp phòng thủ

Ba lớp độc lập, mỗi lớp riêng lẻ đều đủ khả năng chặn truy cập chéo tenant — không có một điểm
lỗi duy nhất (single point of failure):

1. **Lớp Guard** (`TenantGuard`, ở trên) — từ chối request trước khi handler chạy, với mọi
   trường hợp tenant của resource xác định được ngay từ route.
2. **Lớp Query (Prisma middleware)** — một middleware `$use` bọc mọi query trên các model thuộc
   tenant (cùng danh sách model có soft-delete trong `docs/DATABASE_DESIGN.md`, cộng thêm các
   bảng con của chúng) và tự động chèn `company_id: currentCompanyId` vào mệnh đề `where`, lấy
   `currentCompanyId` từ context theo request (`nestjs-cls` / `AsyncLocalStorage`) do
   `JwtAuthGuard` set. Nhờ đó, một service method dù **quên** lọc theo company vẫn không thể làm
   lộ dữ liệu — điều kiện lọc bị thiếu sẽ được middleware tự thêm vào. Request của `SUPER_ADMIN`
   tường minh tắt middleware này (bằng một cờ đánh dấu trong context), vì đọc chéo tenant chính là
   công việc của Super Admin.
3. **Kiểm tra tường minh trong service** — để phòng thủ theo chiều sâu (defense-in-depth) và cho
   rõ ràng, các luồng ghi (create/update) vẫn tự khẳng định
   `resource.companyId === ctx.companyId` trước khi thực hiện thay đổi, thay vì chỉ dựa vào
   middleware. Đây cũng là điểm để trả về đúng loại lỗi (xem mục 6).
4. *(Tuỳ chọn, Phase 6+)* **Postgres RLS** dùng `current_setting('app.company_id')` set theo từng
   transaction — lớp thứ tư, phòng thủ trước lỗi trong code ứng dụng, không thay thế 3 lớp trên.
   Hoãn lại theo §14.

## 5. Chống IDOR

- Không resource nào được lấy chỉ bằng ID đơn thuần. Mọi repository method nhận ID cũng đồng thời
  nhận context tenant (và, khi cần, context department/assignment) của caller, và gộp vào ngay
  trong query (`findFirst({ where: { id, companyId, ... } })`), **không bao giờ** dùng
  `findUnique({ where: { id } })` rồi kiểm tra riêng sau đó — cách làm đó chính là kẽ hở khiến bước
  kiểm tra dễ bị bỏ sót về sau.
- ID dùng UUIDv4 (không tuần tự, không đoán được) theo `docs/DATABASE_DESIGN.md`.
- Tải file dùng signed URL, thời hạn ngắn (§9), nên riêng `storage_key` của file không đủ để tải
  được — việc cấp signed URL bản thân nó là một hành động cần authorization, được kiểm tra theo
  đúng luật sở hữu request/message như mọi hành động khác.

## 6. Chính sách lỗi: 403 và 404

- **Truy cập chéo tenant** (user Company A gọi đến ID resource của Company B): trả về **`404 Not
  Found`**. Trả `403` sẽ vô tình xác nhận rằng ID đó tồn tại ở một tenant khác — bản thân đó đã là
  một hình thức rò rỉ thông tin.
- **Cùng tenant, không đủ quyền** (ví dụ: `VIEWER` gọi endpoint ghi dữ liệu, hoặc
  `DEPARTMENT_MEMBER` không phải assignee cố đổi `processing_status`): trả về **`403 Forbidden`**
  với body `{ success: false, error: { code, message } }` theo §19 — vì sự tồn tại của resource đã
  là hợp lệ trong chính tenant của caller, không có gì cần giấu.

## 7. Testing (tương ứng §22)

Mỗi quy tắc ở trên có ít nhất một test tự động ở tầng guard/service, không chỉ dừng ở test tích
hợp (integration smoke test):

- Đọc/ghi chéo tenant theo ID → 404, áp dụng cho mọi entity thuộc tenant.
- Đổi `processing_status` bởi người không phải assignee/admin → 403.
- `VIEWER` cố tạo/sửa/đổi trạng thái/gửi tin nhắn → 403.
- Visibility chéo phòng ban (thành viên Phòng A gọi đến request chỉ thuộc Phòng B, không phải
  assignee/participant) → 404/403 theo đúng luật visibility ở §5.
- Refresh token bị dùng lại sau khi đã rotate → cả họ token bị revoke, lần refresh kế tiếp thất
  bại.
- Đổi mật khẩu làm tăng `tokenVersion` → access token đã cấp trước đó bị từ chối, dù chưa hết hạn
  (trong khung thời gian 15 phút vốn đã ngắn).
