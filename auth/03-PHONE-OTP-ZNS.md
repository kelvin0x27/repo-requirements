# Phase 3 — Đăng nhập SĐT + OTP (gửi qua Zalo ZNS)

[← Phase 2](02-GOOGLE.md) · [README](README.md) · **Phase 3** · [Phase 4: Zalo Mini App →](04-ZALO-MINI-APP.md)

Cần làm xong [Phase 1](01-SETUP-EMAIL-PASSWORD.md) và [Phase 2](02-GOOGLE.md) trước.

| Bước | Nội dung | Hướng dẫn | Đáp án |
| --- | --- | --- | --- |
| 8 | SĐT + OTP, gửi qua ZNS, tự refresh token OA, gắn / gỡ SĐT | [P1](#p1-b8) | [P2](#p2-b8) |

**Kết quả của phase:**

| Route | Làm gì |
| --- | --- |
| `POST /api/auth/phone/otp { phone }` | Gửi mã 6 số → `{ expiresIn: 300, resendAfter: 60 }` |
| `POST /api/auth/phone/verify { phone, code }` | Mã đúng → `{ user, tokens, isNewUser }`. SĐT chưa có tài khoản thì **tự tạo** (đăng ký và đăng nhập là 1 bước) |
| `POST /api/me/phone/otp { phone }` | Đang đăng nhập → gửi mã để gắn SĐT (thêm mới hoặc đổi số) |
| `POST /api/me/phone/verify { phone, code }` | Mã đúng → gắn SĐT, trả profile |
| `DELETE /api/me/phone` | Gỡ SĐT (không cho gỡ cách đăng nhập cuối cùng) |

`phone` nhận các dạng `0912345678`, `+84 912 345 678`, `84-912-345-678`. Server lưu và trả về dạng `84912345678`.

---

# PHẦN 1. HƯỚNG DẪN TỰ LÀM

Phần này **không có code đáp án**, chỉ mô tả. Mỗi file mở đầu bằng **File này để làm gì**. Mỗi hàm ghi `tên(tham số) → kiểu trả về`, rồi **Để làm gì** (dùng ở route / thao tác nào của user) và **Làm thế nào** (từng bước, gọi hàm nào). Bí quá thì mở [Phần 2](#p2-b8).

**Quy ước code:** mọi hàm viết dạng arrow function (`const f = () => {}`, hàm trong object `f: () => {}`, method trong class `f = () => {}`); giá trị chuỗi dùng ở nhiều chỗ (mã lỗi, purpose, provider...) khai báo bằng `enum`.

## ZNS là gì, chuẩn bị gì

**Bài toán:** user gõ SĐT `0912345678` trên app → server gửi 1 mã 6 số tới SĐT đó → user gõ lại mã → server biết user đúng là chủ SĐT, cho đăng nhập. Mã này gọi là **OTP** (One-Time Password: mật khẩu dùng 1 lần, sống vài phút).

Gửi mã tới SĐT bằng cách nào? Phase này dùng **ZNS** (Zalo Notification Service, tài liệu mới gọi là **ZBS**): gửi tin nhắn Zalo **theo mẫu đã duyệt** từ **Official Account (OA)** của công ty (trang Zalo chính thức của doanh nghiệp) tới **SĐT có tài khoản Zalo**. Rẻ hơn SMS brandname, nhưng có giới hạn:

- SĐT **không có Zalo** thì không nhận được tin (lỗi `-118`).
- Nội dung phải theo **template** (mẫu tin) đã được Zalo duyệt. Server chỉ điền mã vào chỗ trống.
- Mỗi tin tốn tiền, có quota theo ngày.

**Chuẩn bị (làm một lần, bằng tay, cần tài khoản doanh nghiệp):**

1. **Zalo OA** đã xác thực.
2. Tạo app ở developers.zalo.me, liên kết app với OA. Lấy **App ID** và **Secret key** → `ZALO_APP_ID`, `ZALO_APP_SECRET`.
3. Bật ZNS cho OA, nạp tiền.
4. Tạo **template loại "Xác thực" (OTP)** rồi chờ duyệt. Lấy `template_id` → `ZNS_OTP_TEMPLATE_ID`. Yêu cầu của template:
   - `template_type = 2`, tag `1` (TRANSACTION).
   - Header chỉ có Logo.
   - Body có đúng 1 thành phần OTP và 1 đoạn văn, không có nút bấm.
   - Tham số OTP thuộc loại 12, tối đa 10 ký tự. Đặt tên tham số là `otp`; đặt tên khác thì sửa `ZNS_OTP_PARAM` cho khớp.
5. **Lấy refresh token OA lần đầu:**
   - Quản trị viên OA cấp quyền cho app → nhận `code` (sống 10 phút, dùng 1 lần).
   - `POST https://oauth.zaloapp.com/v4/oa/access_token`, header `secret_key: <App secret>`, body form `code`, `app_id`, `grant_type=authorization_code` (có PKCE thì gửi thêm `code_verifier`) → nhận `access_token` + `refresh_token`.
   - Đặt `refresh_token` vào `ZALO_OA_REFRESH_TOKEN`.
   - Chi tiết: tài liệu "Xác thực và ủy quyền cho ứng dụng (OA)" trên docs.zaloplatforms.com.

Chưa có OA thì vẫn làm được hết phase này: đặt `OTP_SENDER=console`, server in mã ra log thay vì gửi Zalo (xem 8.7).

**Token của OA (đã đối chiếu tài liệu Zalo ngày 26/11/2026):**

Mỗi lần gửi tin ZNS, server phải kèm **access token** của OA (giấy phép gửi tin). Access token hết hạn thì dùng **refresh token** để xin cái mới.

| | Sống | Ghi chú |
| --- | --- | --- |
| Access token | 25 giờ (`expires_in: "90000"`, là **chuỗi**) | Có token mới thì token cũ chết ngay |
| Refresh token | 3 tháng | **CHỈ DÙNG ĐƯỢC 1 LẦN.** Mỗi lần refresh nhận refresh token mới, phải lưu lại ngay |

**Hệ quả:**

- Hai nơi cùng refresh bằng 1 refresh token thì nơi chậm hơn dùng token đã chết và **mất luôn quyền gửi**. Phải làm lại bước 5 bằng tay. File 8.8 viết ra để chặn chuyện này.
- Server không chạy suốt 3 tháng → refresh token hết hạn → làm lại bước 5.
- `ZALO_OA_REFRESH_TOKEN` trong env **chỉ dùng 1 lần** để nạp vào DB. Lần refresh đầu xong thì giá trị trong env đã chết. **Xoá DB (hoặc xoá bảng `zalo_oa_tokens`) thì phải lấy refresh token mới**, không dùng lại giá trị cũ trong env được.

**Một số mã lỗi ZNS hay gặp** (Zalo trả trong field `error` của JSON, `0` = thành công):

| Mã | Ý nghĩa |
| --- | --- |
| `-124` | Access token không hợp lệ → server tự refresh rồi gửi lại 1 lần |
| `-108` | SĐT không hợp lệ |
| `-118` | SĐT không có tài khoản Zalo |
| `-109`, `-117` | Template sai / không có quyền dùng template |
| `-115` | Hết tiền |
| `-144`, `-147` | Hết quota trong ngày |
| `-133` | Không được gửi ban đêm (22:00–07:00 giờ VN). **Chưa xác nhận được** template OTP có được miễn hay không: thử bằng tài khoản thật trước khi go-live |

## Luồng

**Gửi mã** (`POST /api/auth/phone/otp`, user bấm "Gửi mã" trên màn đăng nhập bằng SĐT):

```
POST /auth/phone/otp { phone } → phoneSchema chuẩn hoá về 84xxxxxxxxx (sai → 422)
      │
      ▼
OtpService.send(phone, OtpPurpose.LOGIN)
  code = 6 số ngẫu nhiên (crypto.randomInt)
  ┌─ transaction ──────────────────────────────────────────────────────────
  │ otpRepo.lockPhone    khoá theo SĐT, request khác cùng SĐT phải chờ tới COMMIT
  │ otpRepo.sendStats    mã gần nhất < 60 giây?      ── có ──→ 429 OTP_COOLDOWN (rollback)
  │                      đã gửi ≥ 5 mã trong 1 giờ?  ── có ──→ 429 OTP_LIMIT (rollback)
  │ otpRepo.replace      huỷ mã cũ chưa dùng của phone + purpose, lưu mã mới
  │                      (HMAC, hết hạn 5 phút) → id
  └─ COMMIT (nhả khoá) ────────────────────────────────────────────────────
  sender.send(phone, code)   ← ngoài transaction   ── lỗi ──→ xoá mã id + log → 503 OTP_SEND_FAILED
      │
      ▼
{ expiresIn: 300, resendAfter: 60 }
```

**Nhập mã** (`POST /api/auth/phone/verify`, user gõ 6 số vừa nhận rồi bấm "Đăng nhập"):

```
POST /auth/phone/verify { phone, code }
OtpService.verify(phone, OtpPurpose.LOGIN, code):
  otpRepo.attempt   lấy mã mới nhất còn hiệu lực của phone + purpose và
                    tăng attempts trong CÙNG 1 câu, chỉ khi attempts < 5   ── không có ──→ 400 OTP_INVALID
  safeEqual(code_hash, hashOtp(phone, purpose, code))?                    ── khác ──→ 400 OTP_INVALID
  otpRepo.consume   đánh dấu đã dùng, chỉ khi chưa ai dùng                ── false ──→ 400 OTP_INVALID
      │
      ▼
findOrCreateByPhone   tìm user theo phone; không có thì tạo user chỉ có SĐT (email null, tên "Người dùng <4 số cuối>")
                      (dính 23505 vì request khác vừa tạo → tìm lại, isNewUser = false)
startSession → { user, tokens, isNewUser }
```

**Gửi qua ZNS** (bên trong `sender.send` khi `OTP_SENDER=zns`):

```
ZnsOtpSender.send(phone, code)
  token = tokenStore.getAccessToken()
  POST business.openapi.zalo.me/message/template  (header access_token)
    error = -124 (TOKEN_INVALID) → tokenStore.getAccessToken(token cũ) (bắt buộc lấy token mới) → gửi lại đúng 1 lần
  cuối cùng error = 0 → xong
            error ≠ 0 → ném ZnsError(error, message) → OtpService trả 503 OTP_SEND_FAILED
```

**Giữ token OA** (`ZaloOaTokenStore.getAccessToken`):

```
getAccessToken(staleToken?)
  token trong RAM còn > 5 phút và không phải staleToken → trả luôn
  đang có lời gọi khác chạy → dùng chung Promise đó (single-flight)
  transaction (load):
    đọc dòng token duy nhất của bảng zalo_oa_tokens, khoá FOR UPDATE     ← instance khác phải chờ ở đây
    token trong DB còn > 5 phút và khác staleToken → cache + dùng luôn (instance khác vừa refresh)
    còn lại → POST oauth.zaloapp.com/v4/oa/access_token (refresh token trong DB, hoặc trong env nếu DB chưa có)
            → ghi đè token mới (CẢ refresh token mới) → cache → COMMIT
```

<a id="p1-b8"></a>

## Bước 8. SĐT + OTP qua Zalo ZNS

**Mục tiêu:** làm xong bước này thì gọi được:

- `POST /api/auth/phone/otp` body `{ "phone": "0912345678" }` → `200 { "expiresIn": 300, "resendAfter": 60 }`. Dev (`OTP_SENDER=console`) thì mã nằm trong log.
- `POST /api/auth/phone/verify` body `{ "phone": "0912345678", "code": "482913" }` → `200 { user, tokens, isNewUser }`. SĐT chưa có tài khoản thì tự tạo, `isNewUser: true`.
- `POST /api/me/phone/otp`, `POST /api/me/phone/verify` (đã đăng nhập): gắn SĐT vào tài khoản đang dùng.
- `DELETE /api/me/phone`: gỡ SĐT.

**Thuật ngữ của bước này:**

- **HMAC:** băm có khoá bí mật. `HMAC(khoá, dữ liệu)` ra chuỗi hex; không có khoá thì không tính lại được. Khác SHA-256 thường (ai cũng tính được).
- **Advisory lock:** khoá của Postgres theo **một con số** do mình chọn (ở đây là số tính từ SĐT), không cần có dòng nào trong bảng. Request khác xin cùng khoá phải chờ.
- **Single-flight:** nhiều lời gọi cùng lúc dùng chung **1** Promise đang chạy, thay vì mỗi lời gọi tự làm lại từ đầu.
- **Sender:** "cách gửi mã". `ConsoleOtpSender` in ra log (dev), `ZnsOtpSender` gửi Zalo thật (prod). Service chỉ biết interface `OtpSender`, giống `Mailer` ở bước 5.

### 8.1. env

**Để làm gì:** khoá bí mật để băm mã OTP, chọn cách gửi (log hay Zalo), và thông tin của OA Zalo.

| Biến | Mặc định | Khai báo zod | Ý nghĩa |
| --- | --- | --- | --- |
| `OTP_SECRET` | (bắt buộc) | `z.string().min(32, "OTP_SECRET phải dài ít nhất 32 ký tự")` | Khoá HMAC cho mã OTP. **Khác `JWT_SECRET`**: mỗi việc một khoá, lộ khoá này không ảnh hưởng việc kia. Tạo bằng lệnh như `JWT_SECRET` |
| `OTP_SENDER` | `console` | `z.enum(OtpSenderKind).default(OtpSenderKind.CONSOLE)` | `console` = in mã ra log; `zns` = gửi Zalo thật |
| `ZALO_APP_ID`, `ZALO_APP_SECRET` | trống | `z.string().optional()` | App gắn với OA (bước 2 phần chuẩn bị) |
| `ZALO_OA_REFRESH_TOKEN` | trống | `z.string().optional()` | Chỉ dùng lần đầu, khi DB chưa có token (bước 5 phần chuẩn bị) |
| `ZNS_OTP_TEMPLATE_ID` | trống | `z.string().optional()` | `template_id` của template OTP đã duyệt |
| `ZNS_OTP_PARAM` | `otp` | `z.string().default("otp")` | Tên tham số OTP trong template |

Thêm các biến trên (kèm comment) vào `.env.example`, rồi copy sang `.env`.

**`src/config/env.ts`:**

**`export enum OtpSenderKind { CONSOLE = "console", ZNS = "zns" }`** (mới, khai báo đầu file, trước `schema`)

- **Để làm gì:** 2 cách gửi OTP. Giá trị `"console"` / `"zns"` dùng ở 3 chỗ: khai báo `OTP_SENDER` trong `schema`, kiểm tra chéo trong `superRefine` (dưới), và chọn sender trong `app.ts` (8.13). Viết 1 lần trong enum; gõ sai tên (`OtpSenderKind.ZNZ`) thì TypeScript báo lỗi ngay, còn gõ sai chuỗi (`"znz"`) thì không ai biết.
- **Vì sao đặt trong `env.ts`, không đặt trong `src/modules/otp/`:** module otp import `logger`, mà `logger` lại import `env`. `env.ts` import ngược module otp là thành vòng import: lúc `logger` chạy thì `env` chưa có giá trị, app crash khi khởi động. `env.ts` chỉ được import `zod`.
- Khai báo zod: `OTP_SENDER: z.enum(OtpSenderKind).default(OtpSenderKind.CONSOLE)`. Zod 4 nhận thẳng TS enum.

1. **Helper `csv`** (khai báo đầu file, cạnh `bool`):

   ```ts
   const csv = z.string().default("").transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean));
   ```

   Đổi chuỗi `"a, b,,c"` thành mảng `["a", "b", "c"]`. Sửa `GOOGLE_CLIENT_IDS` (phase 2) thành `GOOGLE_CLIENT_IDS: csv`; kết quả y như cũ, chỉ gọn hơn.
2. Thêm 7 biến ở bảng trên vào `z.object({ ... })`.
3. **Kiểm tra chéo giữa các biến:** sau `z.object({ ... })` nối thêm `.superRefine((e, ctx) => { ... })`. `superRefine` chạy sau khi từng biến đã đúng kiểu, cho phép kiểm tra "biến A thế này thì biến B phải thế kia". Mỗi lỗi gọi `ctx.addIssue({ code: "custom", path: ["TÊN_BIẾN"], message: "..." })`; `path` là tên biến sai, nên log lúc khởi động chỉ đúng biến đó.
   - `e.NODE_ENV === "production" && e.OTP_SENDER === OtpSenderKind.CONSOLE` → lỗi ở `OTP_SENDER` ("Production không được in OTP ra log"). Mã OTP nằm trong log thì ai đọc được log cũng đăng nhập được mọi tài khoản.
   - `e.OTP_SENDER === OtpSenderKind.ZNS` → `for (const key of ["ZALO_APP_ID", "ZALO_APP_SECRET", "ZNS_OTP_TEMPLATE_ID"] as const)`: `!e[key]` → lỗi ở `key` ("Bắt buộc khi OTP_SENDER=zns"). `ZALO_OA_REFRESH_TOKEN` **không** bắt buộc (DB có token rồi thì không cần).

**`src/errors.ts`:**

**`export enum ErrorCode`** (sửa: thêm mã lỗi của phase này, xoá 1 mã không còn dùng)

- **Để làm gì:** mọi mã lỗi API vẫn nằm ở 1 chỗ. Code ném lỗi viết `ErrorCode.OTP_INVALID`, không viết chuỗi `"OTP_INVALID"`.
- **Làm thế nào:** thêm vào enum (mỗi phần tử key = value, ví dụ `OTP_INVALID = "OTP_INVALID"`):
  - `SERVICE_UNAVAILABLE` (mã mặc định của lớp lỗi mới bên dưới);
  - `OTP_COOLDOWN`, `OTP_LIMIT`, `OTP_SEND_FAILED`, `OTP_INVALID` (8.10);
  - `NO_EMAIL` (8.11), `EMAIL_REQUIRED`, `PHONE_ALREADY_LINKED`, `PHONE_IN_USE`, `PHONE_NOT_FOUND` (8.12).
  - **Xoá** `EMAIL_NOT_VERIFIED`: 8.11 bỏ đoạn ném lỗi này, không còn chỗ nào dùng.

**`export class ServiceUnavailableError extends AppError`** (mới)

- **Để làm gì:** gửi OTP lỗi (Zalo sập, hết tiền...): lỗi phía mình, không phải lỗi của user → `503`.
- **Làm thế nào:** `constructor(message = "Service unavailable", code = ErrorCode.SERVICE_UNAVAILABLE) { super(503, message, code); }`, giống các lớp lỗi ở phase 1.

### 8.2. `migrations/004_phone_otp.sql`

**File này để làm gì:** cho phép user không có email (đăng ký bằng SĐT), thêm cột SĐT, tạo bảng lưu mã OTP và bảng lưu token OA. Tạo file mới trong `migrations/`, lần `pnpm dev` / `pnpm test` kế tiếp `migrate()` tự chạy.

1. `ALTER TABLE users ALTER COLUMN email DROP NOT NULL;`: user đăng ký bằng SĐT không có email. Cột `UNIQUE` của Postgres cho phép nhiều dòng `NULL`, nên nhiều user không email vẫn được.
2. `ALTER TABLE users ADD COLUMN phone TEXT UNIQUE;`: SĐT dạng `84xxxxxxxxx`. `UNIQUE` = 1 SĐT chỉ thuộc 1 user. **Chỉ ghi khi đã xác minh bằng OTP**, nên không cần cột `phone_verified_at`.
3. Bảng `otp_codes`: mỗi lần gửi mã thêm 1 dòng.

| Cột | Kiểu | Ý nghĩa |
| --- | --- | --- |
| `id` | `BIGSERIAL PRIMARY KEY` | |
| `phone` | `TEXT NOT NULL` | Mã gửi tới SĐT nào |
| `purpose` | `TEXT NOT NULL CHECK (purpose IN ('login', 'link'))` | `login` = đăng nhập; `link` = gắn SĐT vào tài khoản đang đăng nhập |
| `code_hash` | `TEXT NOT NULL` | HMAC của mã. **Không lưu mã gốc** |
| `attempts` | `INT NOT NULL DEFAULT 0` | Đã nhập thử bao nhiêu lần. Tới 5 là khoá |
| `expires_at` | `TIMESTAMPTZ NOT NULL` | Hết hạn lúc nào (5 phút sau khi gửi) |
| `consumed_at` | `TIMESTAMPTZ` | `NULL` = còn dùng được. Có giá trị = đã dùng, hoặc bị huỷ vì đã gửi mã mới |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT now()` | Gửi lúc nào. Dùng cho cooldown 60 giây và giới hạn 5 mã / giờ |

   Thêm `CREATE INDEX otp_codes_lookup ON otp_codes (phone, purpose, created_at DESC);`: các câu đếm số mã đã gửi và tìm mã mới nhất đều lọc theo SĐT và sắp theo thời gian.

4. Bảng `zalo_oa_tokens`: lưu access token + refresh token của OA, để restart server không mất, nhiều instance dùng chung.

| Cột | Kiểu | Ý nghĩa |
| --- | --- | --- |
| `id` | `INT PRIMARY KEY DEFAULT 1 CHECK (id = 1)` | `CHECK (id = 1)` đảm bảo bảng **chỉ có đúng 1 dòng** |
| `access_token` | `TEXT NOT NULL` | |
| `refresh_token` | `TEXT NOT NULL` | Refresh token **mới nhất** (cái cũ đã chết) |
| `expires_at` | `TIMESTAMPTZ NOT NULL` | Access token hết hạn lúc nào |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT now()` | |

### 8.3. `src/lib/phone.ts`

**File này để làm gì:** user gõ SĐT theo đủ kiểu (`0912345678`, `+84 912 345 678`, `84-912-345-678`). File này đổi mọi kiểu về **1 dạng duy nhất** `84912345678`, trước khi lưu DB hay gửi Zalo.

**`export const normalizeVnPhone = (input: string)` → `string | null`**

- **Để làm gì:** chuẩn hoá 1 SĐT. Ví dụ `normalizeVnPhone("+84 912 345 678")` → `"84912345678"`; `normalizeVnPhone("0212345678")` (số bàn) → `null`.
- **Làm thế nào:**
  1. Bỏ khoảng trắng, dấu chấm, ngoặc đơn, gạch ngang: `const compact = input.replace(/[\s.()-]/g, "")`.
  2. So mẫu: `const m = compact.match(/^(?:\+?84|0)([35789]\d{8})$/)`. Nghĩa là: mở đầu bằng `+84`, `84` hoặc `0`, sau đó đúng 9 chữ số mà chữ số đầu là 3, 5, 7, 8 hoặc 9 (đầu số di động VN). Số bàn (`02x`) không nhận được Zalo nên bị loại.
  3. `return m ? \`84${m[1]}\` : null`.

**`export const phoneSchema`** = `z.string().max(20).transform(...)`

- **Để làm gì:** luật cho field `phone` trong body. Dùng ở `phoneOtpSchema`, `phoneVerifySchema` (8.11). Body `{ "phone": "0912 345 678" }` → sau `parse` là `{ phone: "84912345678" }`; body `{ "phone": "12345" }` → `422 VALIDATION_ERROR`.
- **Làm thế nào:** `.transform((v, ctx) => { ... })`:
  1. `const phone = normalizeVnPhone(v)`.
  2. `!phone` → `ctx.addIssue({ code: "custom", message: "Invalid Vietnamese mobile number" })` rồi `return z.NEVER`. `z.NEVER` báo cho zod "parse thất bại", nên lỗi ra `422` như mọi lỗi validate khác.
  3. Đúng thì `return phone`. Route và service luôn nhận dạng `84...`, không phải tự chuẩn hoá lại.
- **Vì sao phải chuẩn hoá:** `0912...` và `+84912...` là cùng một số. Không chuẩn hoá thì 1 người có 2 tài khoản, và giới hạn gửi mã theo SĐT bị lách bằng cách đổi cách viết số.

### 8.4. `src/lib/http.ts`

**File này để làm gì:** gói việc "gọi 1 API bên ngoài và đọc JSON" vào 1 hàm. File 8.8 (lấy token Zalo) và 8.9 (gửi tin ZNS) đều dùng.

**`export const fetchJson = async <T>(url, schema: z.ZodType<T>, init: RequestInit = {}, timeoutMs = 10_000)` → `Promise<T>`**

- **Để làm gì:** gọi `fetch`, đợi tối đa `timeoutMs`, kiểm tra HTTP status, rồi kiểm tra JSON trả về có đúng dạng `schema` không. Trả về object đã đúng kiểu TypeScript. Giống `fetchJson` của guide giá vàng, có thêm `schema`.
- **Làm thế nào:**
  1. `const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })`. Quá giờ thì `fetch` tự huỷ và ném lỗi, không treo mãi.
  2. `!res.ok` (status không phải 2xx) → `throw new Error(\`HTTP ${res.status} from ${new URL(url).host}\`)`.
  3. `return schema.parse(await res.json())`. JSON sai dạng → zod ném lỗi.
- Đầu file chỉ cần kiểu: `import type { z } from "zod"`.

### 8.5. `src/modules/users/users.repo.ts`

**Sửa để làm gì:** user giờ có thể **không có email** (đăng ký bằng SĐT) và **có SĐT**.

- **`UserRow`**: `email: string | null` (null = đăng ký bằng SĐT/Zalo); thêm `phone: string | null` (null = chưa gắn SĐT).
- **`toPublicUser`**: thêm `phone: u.phone` ngay sau `emailVerified`. Client cần SĐT để hiện ở màn "Tài khoản".

**`create: async (input, db = pool)`** (sửa: đổi kiểu tham số, mọi chỗ gọi phải theo)

- **Để làm gì:** tạo được user chỉ có SĐT, không email, không mật khẩu.
- **Làm thế nào:**
  1. Kiểu `input`: `email: string | null` (trước là `string`), thêm `phone?: string`.
  2. SQL thêm cột `phone`: `INSERT INTO users (email, password_hash, name, avatar_url, email_verified_at, phone) VALUES ($1, $2, $3, $4, CASE WHEN $5::boolean THEN now() END, $6) RETURNING *`, với `$6` = `input.phone ?? null`.
- **Sau khi đổi `email` thành `string | null`:** TypeScript báo lỗi ở mọi chỗ dùng `user.email` như một `string` chắc chắn (`sendVerification`, `forgotPassword`...). Sửa ở 8.11.

**`findByPhone: async (phone, db = pool)` → `Promise<UserRow | undefined>`** (mới, viết trong object `usersRepo` như các hàm khác)

- **Để làm gì:** user nhập đúng mã OTP → tìm xem SĐT này đã có tài khoản chưa. Cũng dùng để kiểm tra SĐT đã thuộc người khác chưa trước khi gắn.
- **Làm thế nào:** `SELECT * FROM users WHERE phone = $1`, trả `rows[0]`.

**`setPhone: async (id, phone: string | null, db = pool)` → `Promise<void>`**

- **Để làm gì:** gắn SĐT vào tài khoản (sau khi xác minh OTP), hoặc gỡ SĐT (`phone = null`).
- **Làm thế nào:** `UPDATE users SET phone = $2, updated_at = now() WHERE id = $1`. SĐT đã thuộc user khác thì Postgres ném lỗi `23505` (vi phạm `UNIQUE`). **Không bắt ở đây**, để service bắt và trả `409 PHONE_IN_USE`.

**`list: async ({ limit, offset, q })`** (sửa)

- **Để làm gì:** admin tìm user theo SĐT được.
- **Làm thế nào:** điều kiện `where` thêm `OR strpos(phone, $1) > 0`. Không cần `lower()`, SĐT chỉ có số.

### 8.6. `src/modules/otp/otp.repo.ts`

**File này để làm gì:** mọi câu SQL trên bảng `otp_codes`: lưu mã mới, đếm số mã đã gửi, đếm số lần nhập sai, đánh dấu mã đã dùng. `OtpService` (8.10) gọi các hàm ở đây.

```
gửi mã:  lockPhone (khoá SĐT) → sendStats (gửi gần quá? nhiều quá?) → replace (huỷ mã cũ, lưu mã mới)
         gửi lỗi → delete (xoá mã vừa lưu)
nhập mã: attempt (lấy mã mới nhất + tăng số lần nhập) → so HMAC → consume (đánh dấu đã dùng)
```

Đầu file: `import { type Db, pool } from "@/db/pool"`. File export 2 thứ:

- **`export enum OtpPurpose { LOGIN = "login", LINK = "link" }`**: mã dùng để đăng nhập hay để gắn SĐT. Mã của mục đích này không dùng được cho mục đích kia. Giá trị chuỗi phải khớp `CHECK (purpose IN ('login', 'link'))` của bảng (8.2). Service gọi `otp.send(phone, OtpPurpose.LOGIN)`, không viết `"login"`.
- **`export const otpRepo = { ... }`**: object gồm 6 hàm dưới đây, mỗi hàm viết `tên: async (...) => { ... }`.

**`replace: async ({ phone, purpose, codeHash, ttlSeconds }, db = pool)` → `Promise<string>`** (id của mã mới)

- **Để làm gì:** user bấm "Gửi mã" → huỷ mọi mã cũ chưa dùng của SĐT này (cùng `purpose`), rồi lưu mã mới. Lúc nào cũng chỉ mã mới nhất nhập được.
- **Làm thế nào:** 2 câu, cùng `db`:
  1. `UPDATE otp_codes SET consumed_at = now() WHERE phone = $1 AND purpose = $2 AND consumed_at IS NULL`.
  2. `INSERT INTO otp_codes (phone, purpose, code_hash, expires_at) VALUES ($1, $2, $3, now() + make_interval(secs => $4)) RETURNING id`. Trả `rows[0].id`.
  - `OtpService.send` gọi trong transaction và truyền `tx`.

**`delete: async (id)` → `Promise<void>`**

- **Để làm gì:** gửi tin Zalo lỗi → xoá mã vừa lưu, để mã đó không tính vào cooldown 60 giây; user bấm "Gửi lại" được ngay.
- **Làm thế nào:** `pool.query("DELETE FROM otp_codes WHERE id = $1", [id])`.

**`lockPhone: async (phone, db: Db)` → `Promise<void>`**

- **Để làm gì:** user bấm "Gửi mã" 2 lần thật nhanh (hoặc kẻ gian bắn 20 request cùng lúc) → request thứ 2 trở đi phải **chờ** request đầu xong mới được kiểm tra cooldown. Không khoá thì cả 20 cùng thấy "chưa gửi mã nào" → gửi 20 tin, mất tiền.
- **Làm thế nào:** `await db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [phone])`.
  - `hashtext(phone)` đổi chuỗi SĐT thành 1 con số; `pg_advisory_xact_lock(số)` khoá theo số đó.
  - Bản `xact` tự nhả khoá khi transaction COMMIT hoặc ROLLBACK, không phải tự nhả.
  - `db` **không có mặc định**, bắt buộc truyền `tx`. Gọi trên `pool` thì mỗi câu là 1 transaction riêng, khoá nhả ngay sau câu đó → vô dụng.
- **Vì sao không dùng `SELECT ... FOR UPDATE`:** SĐT gửi lần đầu chưa có dòng nào trong `otp_codes` để khoá. Advisory lock khoá theo giá trị, không cần dòng.

**`sendStats: async (phone, db = pool)` → `Promise<{ lastAt: Date | null; lastHour: number }>`**

- **Để làm gì:** biết SĐT này được gửi mã lần cuối lúc nào (`lastAt`, để chặn gửi lại trong 60 giây) và đã gửi bao nhiêu mã trong 1 giờ qua (`lastHour`, tối đa 5). Đếm chung cả `login` lẫn `link`, vì tiền tin nhắn tính theo SĐT.
- **Làm thế nào:**
  1. 1 câu đếm cả 2 số:

     ```sql
     SELECT max(created_at) AS last_at,
            count(*) FILTER (WHERE created_at > now() - interval '1 hour')::int AS last_hour
       FROM otp_codes WHERE phone = $1
     ```

     `count(*) FILTER (WHERE ...)` = chỉ đếm các dòng thoả điều kiện. `::int` vì `count` trả `bigint`, `pg` đổi `bigint` thành chuỗi.
  2. `return { lastAt: r?.last_at ?? null, lastHour: r?.last_hour ?? 0 }` với `r = rows[0]`. Chưa gửi lần nào thì `max` ra `NULL` → `lastAt: null`.
  - Nhận `db` để chạy trên `tx`, cùng transaction với `lockPhone`.

**`attempt: async (phone, purpose, maxAttempts)` → `Promise<{ id, code_hash, attempts } | undefined>`**

- **Để làm gì:** user gõ mã rồi bấm "Đăng nhập" → lấy mã mới nhất còn hiệu lực của SĐT, **đồng thời** cộng 1 vào số lần nhập. Đã nhập đủ 5 lần thì không trả gì (mã coi như bị khoá), kể cả lần 6 gõ đúng.
- **Làm thế nào:** 1 câu `UPDATE`, chạy trên `pool`:

  ```sql
  UPDATE otp_codes SET attempts = attempts + 1
   WHERE id = (
     SELECT id FROM otp_codes
      WHERE phone = $1 AND purpose = $2 AND consumed_at IS NULL AND expires_at > now()
      ORDER BY created_at DESC LIMIT 1
   ) AND attempts < $3
  RETURNING id, code_hash, attempts
  ```

  Trả `rows[0]` (không có dòng → `undefined`).
- **Vì sao tăng đếm trước rồi mới so mã:** mã 6 số có 1 triệu khả năng. Nếu SELECT rồi so, rồi mới tăng, kẻ gian bắn 100 request đoán song song thì cả 100 đều đọc thấy `attempts = 0` và cùng được so. Tăng trong 1 câu `UPDATE` có điều kiện `attempts < 5` thì chỉ 5 request đầu nhận được dòng, các request sau nhận `undefined`.

**`consume: async (id)` → `Promise<boolean>`**

- **Để làm gì:** mã đúng → đánh dấu đã dùng để không đăng nhập lần 2 được. `false` = request khác (cùng mã đúng, gửi cùng lúc) vừa dùng mất.
- **Làm thế nào:** `const { rowCount } = await pool.query("UPDATE otp_codes SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL", [id])`, `return rowCount === 1`.

### 8.7. `src/modules/otp/otp-sender.ts`

**File này để làm gì:** khai báo "cách gửi mã" chung, và bản gửi giả cho dev. `OtpService` chỉ gọi `sender.send(phone, code)`, không biết mã đi qua Zalo hay in ra log. Giống `Mailer` / `SmtpMailer` ở bước 5.

- **`export interface OtpSender { send: (phone: string, code: string) => Promise<void> }`**: gửi lỗi (hết quota, SĐT không có Zalo...) thì **ném lỗi**.

**`export class ConsoleOtpSender implements OtpSender`**

- **Để làm gì:** dev chưa có OA Zalo vẫn test được: gọi `/phone/otp`, mở terminal đang chạy `pnpm dev`, đọc mã trong log.
- **Làm thế nào:** method viết dạng arrow field: `send = async (phone: string, code: string): Promise<void> => { logger.info({ phone, otp: code }, "OTP (console sender, not really sent)"); };`.
  - Field tên `otp`, **không** đặt `code`: logger đã `redact` `*.code` (bước 1) nên đặt `code` thì log hiện `[Redacted]`.
  - `env.ts` chặn dùng `console` ở production (8.1).

### 8.8. `src/modules/otp/zalo-oa-token.ts`

**File này để làm gì:** luôn có sẵn 1 access token OA còn hạn để gửi ZNS, và tự xin token mới khi sắp hết hạn. Khó ở chỗ refresh token Zalo **chỉ dùng được 1 lần**: 2 nơi (2 request, hoặc 2 server) cùng refresh thì nơi chậm hơn làm hỏng token và mất quyền gửi. File này chặn chuyện đó bằng 2 lớp:

- Trong 1 process: nhiều request cùng cần token mới → dùng chung 1 lần refresh (single-flight).
- Giữa nhiều process/server: token lưu trong DB, refresh trong transaction có `SELECT ... FOR UPDATE` → server khác phải chờ.

**Khai báo đầu file:**

- `const TOKEN_URL = "https://oauth.zaloapp.com/v4/oa/access_token"`: endpoint lấy token OA (như phần chuẩn bị).
- `const EARLY_REFRESH_MS = 5 * 60_000`: refresh sớm 5 phút trước khi hết hạn, khỏi gửi tin bằng token sắp chết.
- `const TokenResponse = z.object({ access_token: z.string().min(1), refresh_token: z.string().min(1), expires_in: z.coerce.number().positive() })`: dạng JSON Zalo trả về. `expires_in` dùng `z.coerce` vì Zalo trả **chuỗi** `"90000"`.
- `interface Config { appId: string; appSecret: string; initialRefreshToken?: string }`: `initialRefreshToken` chỉ dùng khi DB chưa có token (lần chạy đầu).

**`export class ZaloOaTokenStore`**

- `constructor(private readonly config: Config) {}`.
- 2 field private:
  - `cached?: { token: string; expiresAt: number }`: token đang giữ trong RAM, `expiresAt` tính bằng ms.
  - `inflight?: Promise<string>`: lần `load` đang chạy (nếu có).

**`getAccessToken = async (staleToken?: string)` → `Promise<string>`**

- **Để làm gì:** `ZnsOtpSender` gọi trước mỗi lần gửi tin. Thường thì trả ngay token trong RAM. `staleToken` = token vừa bị Zalo từ chối (`-124`): truyền vào để **bắt buộc** lấy token khác, kể cả khi token đó trông như còn hạn.
- **Làm thế nào:**
  1. `const c = this.cached`. `c` có, `c.token !== staleToken`, và `c.expiresAt - EARLY_REFRESH_MS > Date.now()` → `return c.token`.
  2. Không thì: `this.inflight ??= this.load(staleToken).finally(() => { this.inflight = undefined; })`, rồi `return this.inflight`.
     - `??=` = chỉ gán khi `inflight` đang `undefined`. Lời gọi đến sau (khi `load` chưa xong) nhận chung Promise cũ, không gọi `load` lần 2.
     - `.finally` xoá `inflight` khi `load` xong (thành công hay lỗi), để lần sau được refresh lại.

**`private load = (staleToken?: string)` → `Promise<string>`**

- **Để làm gì:** lấy token từ DB, hoặc refresh với Zalo nếu token trong DB cũng sắp hết hạn.
- **Làm thế nào:** `private load = (staleToken?: string): Promise<string> => withTransaction(async (tx) => { ... })` (arrow trả thẳng Promise của `withTransaction`, không cần `async`), bên trong:
  1. `SELECT * FROM zalo_oa_tokens WHERE id = 1 FOR UPDATE` → `row = rows[0]` (có thể chưa có). `FOR UPDATE` khoá dòng: server khác chạy tới câu này phải chờ server này COMMIT.
  2. `row` có, `row.access_token !== staleToken`, `row.expires_at.getTime() - EARLY_REFRESH_MS > Date.now()` → gán `this.cached = { token: row.access_token, expiresAt: row.expires_at.getTime() }`, `return row.access_token`. Trường hợp này xảy ra khi server khác vừa refresh xong trong lúc mình chờ khoá.
  3. `const refreshToken = row?.refresh_token ?? this.config.initialRefreshToken`. Không có → `throw new Error("No Zalo OA refresh token (set ZALO_OA_REFRESH_TOKEN)")`.
  4. Gọi Zalo:

     ```ts
     const t = await fetchJson(TOKEN_URL, TokenResponse, {
       method: "POST",
       headers: { "Content-Type": "application/x-www-form-urlencoded", secret_key: this.config.appSecret },
       body: new URLSearchParams({ refresh_token: refreshToken, app_id: this.config.appId, grant_type: "refresh_token" }),
     });
     ```

     Zalo trả lỗi thì JSON không có `access_token` → zod ném lỗi → transaction rollback, DB giữ nguyên.
  5. `const expiresAt = new Date(Date.now() + t.expires_in * 1000)`.
  6. Ghi DB, lưu **cả** refresh token mới (cái cũ vừa chết):

     ```sql
     INSERT INTO zalo_oa_tokens (id, access_token, refresh_token, expires_at, updated_at)
     VALUES (1, $1, $2, $3, now())
     ON CONFLICT (id) DO UPDATE
       SET access_token = $1, refresh_token = $2, expires_at = $3, updated_at = now()
     ```

     `ON CONFLICT (id) DO UPDATE` = chưa có dòng `id = 1` thì thêm, có rồi thì ghi đè.
  7. `logger.info({ expiresAt }, "Zalo OA token refreshed")`, gán `this.cached`, `return t.access_token`.
- **Vì sao gọi HTTP trong lúc giữ khoá DB:** đó chính là mục đích. Server thứ 2 phải **chờ** server 1 refresh xong và ghi token mới, rồi mới đọc (bước 2 thấy token mới, dùng luôn). Nhả khoá trước khi gọi HTTP thì cả 2 cùng refresh bằng 1 refresh token, và nơi chậm hơn làm hỏng token.

### 8.9. `src/modules/otp/zns-otp-sender.ts`

**File này để làm gì:** bản `OtpSender` gửi thật: gọi API ZNS của Zalo để gửi tin template chứa mã OTP tới SĐT. Dùng khi `OTP_SENDER=zns`.

**Khai báo đầu file:**

- `const ZNS_URL = "https://business.openapi.zalo.me/message/template"`.
- `const TOKEN_INVALID = -124`.
- `const ZnsResponse = z.object({ error: z.number(), message: z.string().optional() })` và `type ZnsResponse = z.infer<typeof ZnsResponse>` (kiểu cùng tên với schema). Thành công Zalo trả `{ error: 0, message: "Success", data: {...} }`; chỉ cần đọc `error`, `message`.

**`export class ZnsError extends Error`**

- **Để làm gì:** lỗi riêng khi Zalo trả `error` khác 0, giữ lại mã lỗi Zalo để log và test nhìn ra (ví dụ `-118` = SĐT không có Zalo).
- **Làm thế nào:** `constructor(readonly zaloCode: number, message?: string) { super(\`ZNS error ${zaloCode}: ${message ?? "unknown"}\`); }`.

**`export class ZnsOtpSender implements OtpSender`**

- `constructor(private readonly tokens: ZaloOaTokenStore, private readonly config: { templateId: string; otpParam: string }) {}`. `tokens` là store ở 8.8; `config` lấy từ env (8.13).

**`send = async (phone: string, code: string)` → `Promise<void>`**

- **Để làm gì:** `OtpService` gọi sau khi đã lưu mã. Gửi tin; access token bị Zalo từ chối thì tự lấy token mới và gửi lại 1 lần.
- **Làm thế nào:**
  1. `const token = await this.tokens.getAccessToken()`; `let res = await this.post(token, phone, code)`.
  2. `res.error === TOKEN_INVALID` → `res = await this.post(await this.tokens.getAccessToken(token), phone, code)`. Truyền `token` vừa bị từ chối để store bắt buộc lấy token khác. Chỉ thử lại **đúng 1 lần**, không lặp.
  3. `res.error !== 0` → `throw new ZnsError(res.error, res.message)`.
- Lỗi mạng / HTTP không 2xx (từ `fetchJson`) và lỗi lấy token thì để bay lên; `OtpService` bắt hết và trả `503`.
- **Zalo trả HTTP 200 kể cả khi lỗi**, lỗi nằm ở field `error`. `fetchJson` không ném, nên `send` phải tự kiểm tra `error`.

**`private post = (accessToken: string, phone: string, code: string)` → `Promise<ZnsResponse>`**

- **Để làm gì:** 1 lần gọi API gửi tin.
- **Làm thế nào:** arrow trả thẳng kết quả: `=> fetchJson(ZNS_URL, ZnsResponse, { method: "POST", headers: { "Content-Type": "application/json", access_token: accessToken }, body: JSON.stringify({ ... }) })`, body có 4 field:
  - `phone`: SĐT dạng `84...`;
  - `template_id`: `this.config.templateId`;
  - `template_data`: `{ [this.config.otpParam]: code }`, ví dụ `{ otp: "482913" }`;
  - `tracking_id`: **bắt buộc**, tối đa 48 ký tự, không ký tự đặc biệt → `randomUUID().replaceAll("-", "")` (32 ký tự hex). Dùng để tra cứu với Zalo khi khiếu nại.

### 8.10. `src/modules/otp/otp.service.ts`

**File này để làm gì:** logic gửi mã và kiểm tra mã, dùng chung cho cả đăng nhập bằng SĐT (`OtpPurpose.LOGIN`) và gắn SĐT (`OtpPurpose.LINK`). `AuthService` và `MeService` đều gọi `send` / `verify` ở đây.

**Hằng số:**

- `export const OTP_TTL_SECONDS = 5 * 60`: mã sống 5 phút.
- `export const OTP_RESEND_SECONDS = 60`: phải chờ 60 giây mới gửi lại được.
- `const MAX_SENDS_PER_HOUR = 5`: 1 SĐT tối đa 5 mã / giờ.
- `const MAX_ATTEMPTS = 5`: 1 mã nhập sai tối đa 5 lần.

**`const hashOtp = (phone: string, purpose: OtpPurpose, code: string)` → `string`** (khai báo ngoài class)

- **Để làm gì:** băm mã trước khi lưu DB (`replace`) và trước khi so (`verify`). DB chỉ có hash, lộ DB cũng không biết mã.
- **Làm thế nào:** arrow trả thẳng `createHmac("sha256", env.OTP_SECRET).update(\`${phone}:${purpose}:${code}\`).digest("hex")` (import `createHmac` từ `node:crypto`). Ra 64 ký tự hex.
- **Vì sao HMAC, không SHA-256 thường:** mã 6 số chỉ có 1 triệu khả năng. Lộ DB thì kẻ gian tính SHA-256 của cả 1 triệu số trong 1 giây là ra mã. HMAC cần khoá `OTP_SECRET` (không nằm trong DB) nên không dò được.
- **Vì sao gắn `phone` và `purpose` vào:** mã của SĐT A không dùng cho SĐT B được; mã đăng nhập không dùng để gắn SĐT được.

**`export class OtpService`**: `constructor(private readonly sender: OtpSender) {}`. `app.ts` truyền `ConsoleOtpSender` hoặc `ZnsOtpSender`, test truyền bản giả.

**`send = async (phone: string, purpose: OtpPurpose)` → `Promise<{ expiresIn: number; resendAfter: number }>`**

- **Để làm gì:** user bấm "Gửi mã". Chặn gửi quá nhanh / quá nhiều, lưu mã mới, rồi gửi tin. Làm theo luồng "Gửi mã" ở trên.
- **Lỗi:** `429 OTP_COOLDOWN` (chưa đủ 60 giây), `429 OTP_LIMIT` (đủ 5 mã trong giờ), `503 OTP_SEND_FAILED` (gửi lỗi).
- **Làm thế nào:**
  1. Sinh mã **trước**, chưa cần DB: `const code = randomInt(0, 1_000_000).toString().padStart(6, "0")` (import `randomInt` từ `node:crypto`). `padStart` đệm số 0 bên trái: `4821` → `"004821"`. **Không dùng `Math.random()`**: không an toàn cho bảo mật, đoán được.
  2. `const id = await withTransaction(async (tx) => { ... })`, bên trong (mọi lời gọi repo truyền `tx`):
     1. `await otpRepo.lockPhone(phone, tx)`.
     2. `const { lastAt, lastHour } = await otpRepo.sendStats(phone, tx)`.
     3. `lastAt && Date.now() - lastAt.getTime() < OTP_RESEND_SECONDS * 1000` → `throw new TooManyRequestsError("Please wait before requesting a new code", ErrorCode.OTP_COOLDOWN)`.
     4. `lastHour >= MAX_SENDS_PER_HOUR` → `throw new TooManyRequestsError("Too many codes requested, try again later", ErrorCode.OTP_LIMIT)`.
     5. `return otpRepo.replace({ phone, purpose, codeHash: hashOtp(phone, purpose, code), ttlSeconds: OTP_TTL_SECONDS }, tx)`.

     Ném lỗi ở bước 3 / 4 thì rollback, không có gì thay đổi. Không lỗi thì COMMIT, khoá được nhả, `id` là id mã mới.
  3. **Sau** transaction mới gửi: `try { await this.sender.send(phone, code); } catch (err) { ... }`. Trong `catch`:
     - `await otpRepo.delete(id)`: mã đã COMMIT nên không trông vào rollback được, phải tự xoá. Xoá rồi thì không tính vào cooldown, user bấm "Gửi lại" được ngay.
     - `logger.error({ err, phone }, "Send OTP failed")`.
     - `throw new ServiceUnavailableError("Could not send verification code", ErrorCode.OTP_SEND_FAILED)`.
  4. `return { expiresIn: OTP_TTL_SECONDS, resendAfter: OTP_RESEND_SECONDS }`. Client dùng `resendAfter` để hiện đếm ngược "Gửi lại sau 60s".
- **Vì sao phải khoá theo SĐT:** kiểm tra (`sendStats`) rồi mới tạo mã (`replace`) là 2 bước tách rời. Không khoá thì 2 request song song cùng SĐT đều đọc thấy "chưa có mã nào", cùng qua cooldown, cùng **gửi 2 tin**. Bắn 20 request cùng lúc là vượt luôn giới hạn 5 mã / giờ. Có `lockPhone` thì request 2 chờ request 1 COMMIT, rồi mới đọc `sendStats` → thấy mã vừa tạo → `OTP_COOLDOWN`.
- **Vì sao gửi tin ngoài transaction:** gọi Zalo mất tới vài giây. Gửi trong transaction thì suốt thời gian đó giữ 1 connection của pool và giữ khoá SĐT: nhiều người gửi cùng lúc là cạn pool, cả app chậm theo.

**`verify = async (phone: string, purpose: OtpPurpose, code: string)` → `Promise<void>`**

- **Để làm gì:** user gõ mã. Đúng → mã bị đánh dấu đã dùng, hàm trả về bình thường; caller (đăng nhập / gắn SĐT) làm tiếp. Sai → ném lỗi. Làm theo luồng "Nhập mã" ở trên.
- **Làm thế nào:**
  1. `const row = await otpRepo.attempt(phone, purpose, MAX_ATTEMPTS)`.
  2. `const invalid = new BadRequestError("Invalid or expired code", ErrorCode.OTP_INVALID)`.
  3. `!row` → `throw invalid` (không có mã, hết hạn, hết lượt).
  4. `!safeEqual(row.code_hash, hashOtp(phone, purpose, code))` → `throw invalid` (sai mã). `safeEqual` (bước 2) so chuỗi mà không lộ thời gian.
  5. `!(await otpRepo.consume(row.id))` → `throw invalid` (2 request đúng mã cùng lúc, request kia dùng mất).
- Mọi trường hợp sai đều ra **cùng một** lỗi `400 OTP_INVALID`: không cho kẻ gian biết mình sai ở đâu.

### 8.11. `auth.schema.ts` + `auth.service.ts` + `auth.routes.ts`

**Sửa để làm gì:** thêm 2 route đăng nhập bằng SĐT, và sửa các chỗ đang coi `user.email` là chắc chắn có.

#### `auth.schema.ts`

Nhắc lại: route gọi `xxxSchema.parse(req.body)`; body đúng → object sạch, body sai → `422 VALIDATION_ERROR` kèm `details`. Import `phoneSchema` từ `@/lib/phone`.

**`export const phoneOtpSchema = z.object({ phone: phoneSchema })`**

- **Route dùng:** `POST /api/auth/phone/otp` và `POST /api/me/phone/otp`.
- **Body hợp lệ:** `{ "phone": "0912 345 678" }` → `parse` trả `{ phone: "84912345678" }`.
- **Body sai:** `{ "phone": "12345" }` → `422`, `details[0].path = "phone"`.

**`export const phoneVerifySchema = z.object({ phone: phoneSchema, code: z.string().regex(/^\d{6}$/, "Code must be 6 digits") })`**

- **Route dùng:** `POST /api/auth/phone/verify` và `POST /api/me/phone/verify`.
- **Body hợp lệ:** `{ "phone": "0912345678", "code": "482913" }`. `code` là **chuỗi** (giữ được số 0 đầu như `"004821"`), đúng 6 chữ số.
- **Body sai:** `{ "phone": "0912345678", "code": "12ab" }` → `422`, `details[0].path = "code"`.

#### `auth.service.ts`

**`export interface AuthDeps`** (sửa): thêm `otp: OtpService` (import kiểu từ `@/modules/otp/otp.service`). Giờ là `{ mailer, providers, otp }`. `app.ts` truyền vào (8.13).

**`requestPhoneLogin = async (phone: string)` → `Promise<{ expiresIn, resendAfter }>`**

- **Để làm gì:** xử lý `POST /api/auth/phone/otp`: gửi mã đăng nhập.
- **Làm thế nào:** `requestPhoneLogin = async (phone: string) => this.deps.otp.send(phone, OtpPurpose.LOGIN)`. Import `OtpPurpose` từ `@/modules/otp/otp.repo`.

**`loginWithPhone = async (phone: string, code: string, client: ClientInfo)` → `Promise<{ user, tokens, isNewUser }>`**

- **Để làm gì:** xử lý `POST /api/auth/phone/verify`: mã đúng thì đăng nhập. SĐT chưa có tài khoản thì tự tạo (đăng ký và đăng nhập là 1 bước). `isNewUser: true` để app mở màn "Nhập tên" cho user mới.
- **Làm thế nào:**
  1. `await this.deps.otp.verify(phone, OtpPurpose.LOGIN, code)`. Sai thì hàm này ném `400 OTP_INVALID`, dừng ở đây.
  2. `const { user, isNewUser } = await this.findOrCreateByPhone(phone)`.
  3. `return { user: toPublicUser(user), tokens: await startSession(user, client), isNewUser }`.

**`private findOrCreateByPhone = async (phone: string)` → `Promise<{ user: UserRow; isNewUser: boolean }>`**

- **Để làm gì:** tìm user có SĐT này; chưa có thì tạo user chỉ có SĐT.
- **Làm thế nào** (không dùng transaction):
  1. `const found = await usersRepo.findByPhone(phone)`. Có → `return { user: found, isNewUser: false }`.
  2. `try`: `const user = await usersRepo.create({ email: null, phone, passwordHash: null, name: \`Người dùng ${phone.slice(-4)}\` })` (ví dụ "Người dùng 5678"), `return { user, isNewUser: true }`.
  3. `catch (err)`: `const raced = isUniqueViolation(err) ? await usersRepo.findByPhone(phone) : undefined`. `!raced` → `throw err`. Có → `return { user: raced, isNewUser: false }`.
- **Vì sao bước 3:** 2 request đăng nhập lần đầu cùng SĐT chạy song song: cả 2 không tìm thấy user, cả 2 `create`. Request chậm hơn dính `UNIQUE` (`23505`) → tìm lại là thấy user request kia vừa tạo.

**Sửa các hàm cũ vì `email` giờ có thể `null`** (TypeScript sẽ báo lỗi ở các chỗ này sau 8.5):

- **`findOrCreateUser(p, tx)`** (login Google, phase 2):
  - **Bỏ** đoạn ném `400 EMAIL_NOT_VERIFIED` (và xoá `EMAIL_NOT_VERIFIED` khỏi `ErrorCode`, xem 8.1). Thay bằng `const verifiedEmail = p.email && p.emailVerified ? p.email : undefined`: email chỉ được tin khi Google báo đã xác minh.
  - `const existing = verifiedEmail ? await usersRepo.findByEmail(verifiedEmail, tx) : undefined`. Chỉ gộp vào tài khoản có sẵn theo email **đã xác minh**. Nhánh `existing` giữ như phase 2 (email chưa xác minh thì xoá mật khẩu + `markEmailVerified` + thu hồi mọi phiên, rồi `this.attachIdentity(existing.id, p, tx)`).
  - Tạo user mới: `email: verifiedEmail ?? null`, `emailVerified: verifiedEmail !== undefined`, `name: p.name?.trim() || verifiedEmail?.split("@")[0] || "Người dùng"` (phase 2 là "User"). Email chưa xác minh vẫn lưu ở identity (`p.email`) để hiển thị.
  - **Kết quả:** Google không xác minh email giờ **tạo user mới không email**, thay vì báo lỗi.
- **`sendVerification(user)`:** dòng đầu `if (!user.email) return;` (không tạo token, không gửi thư), rồi `const email = user.email` để TypeScript biết `email` là `string`; truyền `email` vào `verifyEmailMessage`.
- **`resendVerification(userId)`:** thêm 1 kiểm tra, thứ tự: không có user → `401`; `!user.email` → `throw new BadRequestError("Account has no email", ErrorCode.NO_EMAIL)`; đã xác minh → `400 EMAIL_ALREADY_VERIFIED`; cooldown → `429`.
- **`forgotPassword(email)`:** gửi thư tới `email` của **tham số** (đã khớp `findByEmail`) thay vì `user.email`, vì kiểu `user.email` giờ là `string | null`: `resetPasswordMessage(email, user.name, token)`.

#### `auth.routes.ts`

Thêm 2 route, cả 2 gắn `limit` (giới hạn theo IP như `/login`). Import `phoneOtpSchema`, `phoneVerifySchema`.

| Route | Các bước trong handler | Trả về |
| --- | --- | --- |
| `POST /phone/otp` | `res.json(await service.requestPhoneLogin(phoneOtpSchema.parse(req.body).phone))` | `200 { expiresIn, resendAfter }` |
| `POST /phone/verify` | `const { phone, code } = phoneVerifySchema.parse(req.body)`, rồi `res.json(await service.loginWithPhone(phone, code, clientInfo(req)))` | `200 { user, tokens, isNewUser }` |

### 8.12. `me.service.ts` + `me.routes.ts`

**Sửa để làm gì:** user đang đăng nhập (bằng email hoặc Google) gắn thêm SĐT, đổi SĐT, hoặc gỡ SĐT ở màn "Tài khoản".

#### `me.service.ts`

**`export interface MeDeps`** (sửa): thêm `otp: OtpService`, giữ `providers`. Giờ là `{ providers, otp }`.

**`const loginMethodCount = (user: UserRow, identities: IdentityRow[])` → `number`** (khai báo ngoài class)

- **Để làm gì:** đếm user đang có mấy cách đăng nhập, để không cho gỡ cách cuối cùng (gỡ xong là user không vào được tài khoản nữa). Dùng ở `removePhone` và `unlinkProvider`.
- **Làm thế nào:** arrow trả thẳng `identities.length + (user.password_hash && user.email ? 1 : 0) + (user.phone ? 1 : 0)`.
  - Mỗi identity (Google, Zalo) = 1 cách.
  - Mật khẩu chỉ tính khi có **cả** email: đăng nhập bằng mật khẩu cần email, có mật khẩu mà không email thì vô dụng.
  - Có SĐT = 1 cách.

`isUniqueViolation` đã có sẵn trong file từ phase 2, `verifyPhoneLink` dùng lại. `linkProvider` không sửa.

**`requestPhoneLink = async (userId: string, phone: string)` → `Promise<{ expiresIn, resendAfter }>`**

- **Để làm gì:** xử lý `POST /api/me/phone/otp`: user nhập SĐT muốn gắn, bấm "Gửi mã".
- **Lỗi:** `400 PHONE_ALREADY_LINKED` (SĐT này đã gắn vào chính tài khoản này), `409 PHONE_IN_USE` (SĐT thuộc tài khoản khác), cộng các lỗi của `otp.send`.
- **Làm thế nào:**
  1. `const owner = await usersRepo.findByPhone(phone)`.
  2. `owner?.id === userId` → `throw new BadRequestError("Phone already linked", ErrorCode.PHONE_ALREADY_LINKED)`.
  3. `owner` có (người khác) → `throw new ConflictError("Phone is used by another account", ErrorCode.PHONE_IN_USE)`.
  4. `return this.deps.otp.send(phone, OtpPurpose.LINK)`.
- **Vì sao kiểm tra trước khi gửi:** SĐT chắc chắn không gắn được thì khỏi tốn 1 tin ZNS.

**`verifyPhoneLink = async (userId: string, phone: string, code: string)` → profile**

- **Để làm gì:** xử lý `POST /api/me/phone/verify`: user gõ mã, SĐT được gắn vào tài khoản. Đã có SĐT cũ thì bị ghi đè (đổi số).
- **Lỗi:** `400 OTP_INVALID`, `409 PHONE_IN_USE`.
- **Làm thế nào:**
  1. `await this.deps.otp.verify(phone, OtpPurpose.LINK, code)`. Purpose `LINK`: mã đăng nhập không dùng ở đây được.
  2. `try { await usersRepo.setPhone(userId, phone); } catch (err) { ... }`: `isUniqueViolation(err)` (ai đó vừa lấy số này giữa lúc gửi mã và nhập mã) → `throw new ConflictError("Phone is used by another account", ErrorCode.PHONE_IN_USE)`; lỗi khác `throw err`.
  3. `return this.getProfile(userId)`.

**`removePhone = async (userId: string)` → `Promise<void>`**

- **Để làm gì:** xử lý `DELETE /api/me/phone`: user gỡ SĐT khỏi tài khoản.
- **Lỗi:** `404 USER_NOT_FOUND`, `404 PHONE_NOT_FOUND` (chưa gắn SĐT), `400 LAST_LOGIN_METHOD` (SĐT là cách đăng nhập duy nhất).
- **Làm thế nào:** `await withTransaction(async (tx) => { ... })`, bên trong:
  1. `SELECT * FROM users WHERE id = $1 FOR UPDATE` → `user`. `FOR UPDATE` khoá dòng user: 2 request gỡ (SĐT và Google) chạy song song không cùng lọt qua bước đếm.
  2. `!user` → `NotFoundError("User not found", ErrorCode.USER_NOT_FOUND)`; `!user.phone` → `NotFoundError("No phone linked", ErrorCode.PHONE_NOT_FOUND)`.
  3. `loginMethodCount(user, await identitiesRepo.listForUser(userId, tx)) <= 1` → `BadRequestError("Cannot remove your only sign-in method", ErrorCode.LAST_LOGIN_METHOD)`.
  4. `await usersRepo.setPhone(userId, null, tx)`.

**`changePassword`** (sửa): ngay sau `const user = await this.getUser(userId)`, **trước** khi kiểm tra mật khẩu cũ, thêm: `!user.email` → `throw new BadRequestError("Add an email before setting a password", ErrorCode.EMAIL_REQUIRED)`. User chỉ có SĐT đặt mật khẩu cũng vô dụng, vì đăng nhập bằng mật khẩu cần email.

**`unlinkProvider`** (sửa): bỏ phép đếm viết tay của phase 2 (số identity + mật khẩu), thay bằng `loginMethodCount(user, identities) <= 1` → `400 LAST_LOGIN_METHOD`. Lý do: cách đếm cũ không tính SĐT, nên user có Google + SĐT không gỡ được Google. Các bước khác giữ như phase 2.

#### `me.routes.ts`

**`export const meRouter = (service, opts: { rateLimitMax: number })`** (sửa: thêm tham số thứ 2, `app.ts` phải truyền theo)

- **Để làm gì:** route `/me/phone/otp` gửi tin tốn tiền, nên cần giới hạn theo IP giống `/auth/phone/otp`. Muốn có `limit` thì router phải nhận `rateLimitMax`, giống `authRouter`.
- **Làm thế nào:**

  ```ts
  // trước
  export const meRouter = (service: MeService) => {
  // sau
  export const meRouter = (service: MeService, opts: { rateLimitMax: number }) => {
    const r = Router();
    r.use(requireAuth);
    const limit = authRateLimit(opts.rateLimitMax);
  ```

  Import `authRateLimit` từ `@/middleware/rate-limit`. Tạo `limit` **trong hàm**, không phải biến module: mỗi app có bộ đếm riêng, test không ảnh hưởng nhau.
- **Sau khi sửa:** `app.ts` gọi `meRouter(new MeService(...))` thiếu tham số → TypeScript báo lỗi. Sửa ở 8.13.

Thêm 3 route (import `phoneOtpSchema`, `phoneVerifySchema` từ `@/modules/auth/auth.schema`; `userId` lấy từ `currentAuth(req).userId`):

| Route | `limit` | Các bước trong handler | Trả về |
| --- | --- | --- | --- |
| `POST /phone/otp` | ✓ | `const { phone } = phoneOtpSchema.parse(req.body)` → `service.requestPhoneLink(userId, phone)` | `200 { expiresIn, resendAfter }` |
| `POST /phone/verify` | ✓ | `const { phone, code } = phoneVerifySchema.parse(req.body)` → `service.verifyPhoneLink(userId, phone, code)` | `200` profile |
| `DELETE /phone` | | `service.removePhone(userId)` | `204` (`res.status(204).end()`) |

**Vì sao `/me/phone/otp` cũng cần `limit` theo IP:** giới hạn trong `OtpService.send` là **theo SĐT**. Một tài khoản có thể gọi `/me/phone/otp` với hàng trăm SĐT khác nhau, số nào cũng chưa chạm cooldown → mỗi lần là 1 tin ZNS mất tiền. Chỉ giới hạn theo IP mới chặn được.

### 8.13. `app.ts`

**Sửa để làm gì:** chọn cách gửi OTP theo env, tạo 1 `OtpService` dùng chung cho auth và me.

- **`export interface AppDeps`** (sửa): thêm `otpSender: OtpSender`. Giờ là `{ mailer, authRateLimitMax, providers, otpSender }`. Test truyền `FakeOtpSender` qua đây.

**`const defaultOtpSender = ()` → `OtpSender`** (khai báo cạnh `defaultProviders`)

- **Để làm gì:** chạy thật (không phải test) thì chọn sender theo `OTP_SENDER`.
- **Làm thế nào:**
  1. `env.OTP_SENDER === OtpSenderKind.CONSOLE` → `return new ConsoleOtpSender()`. Import: `import { env, OtpSenderKind } from "./config/env"`.
  2. Còn lại (`OtpSenderKind.ZNS`):

     ```ts
     const tokens = new ZaloOaTokenStore({
       appId: env.ZALO_APP_ID ?? "",
       appSecret: env.ZALO_APP_SECRET ?? "",
       initialRefreshToken: env.ZALO_OA_REFRESH_TOKEN,
     });
     return new ZnsOtpSender(tokens, { templateId: env.ZNS_OTP_TEMPLATE_ID ?? "", otpParam: env.ZNS_OTP_PARAM });
     ```

     `?? ""` chỉ để qua kiểu TypeScript (các biến khai báo `optional` nên có kiểu `string | undefined`). Thực tế `env.ts` (8.1) đã bắt buộc chúng khi `OTP_SENDER=zns`.

**`export const createApp = (overrides: Partial<AppDeps> = {})`** (sửa)

1. Trong `deps` thêm `otpSender: overrides.otpSender ?? defaultOtpSender()`.
2. `const otp = new OtpService(deps.otpSender)`: tạo **1** service, dùng chung.
3. Truyền `otp` vào deps của cả 2 service, và `opts` cho `meRouter`:

   ```ts
   app.use("/api/auth", authRouter(new AuthService({ ...deps, otp }), { rateLimitMax: deps.authRateLimitMax }));
   app.use("/api/me", meRouter(new MeService({ ...deps, otp }), { rateLimitMax: deps.authRateLimitMax }));
   ```

   `{ ...deps, otp }` = copy mọi field của `deps` rồi thêm `otp`. `AuthService` chỉ đọc `mailer`, `providers`, `otp`; `MeService` chỉ đọc `providers`, `otp`; field thừa không sao.

**Cạm bẫy:**

- **Không giới hạn số tin gửi.** Kẻ gian gọi `/phone/otp` liên tục thì OA hết tiền (_SMS pumping_: spam gửi tin để đốt tiền của mình). Cần đủ 2 lớp: cooldown + giới hạn theo giờ **cho từng SĐT** (trong `OtpService.send`, chặn spam 1 số bằng nhiều IP), và `limit` **theo IP** trên cả `/auth/phone/*` lẫn `/me/phone/*` (chặn 1 IP / 1 tài khoản xoay vòng nhiều số).
- **Kiểm tra cooldown rồi mới tạo mã mà không khoá** → 2 request song song cùng qua kiểm tra, gửi 2 tin. Phải `lockPhone` trong cùng transaction với `sendStats` và `replace`.
- **Gọi ZNS trong transaction** → giữ khoá + connection vài giây mỗi lần gửi, cạn pool khi đông người.
- **Lưu mã bằng SHA-256 thuần** → lộ DB là dò ra mã ngay (chỉ 10⁶ khả năng). Phải dùng HMAC.
- **Kiểm tra số lần nhập bằng SELECT rồi mới UPDATE** → đoán song song vượt giới hạn 5 lần.
- **Dùng chung mã cho "login" và "link"** → mã đăng nhập bị dùng để gắn SĐT vào tài khoản khác.
- **Refresh token OA bị dùng 2 lần** → mất quyền gửi ZNS, phải cấp quyền lại bằng tay. Đừng tự viết đoạn refresh ở chỗ khác, ví dụ một cron job riêng.
- **Chạy 2 môi trường (staging + prod) chung 1 OA**: mỗi môi trường có DB riêng, cùng refresh token của 1 OA → làm hỏng token của nhau. Dùng OA (hoặc app) riêng cho mỗi môi trường, hoặc staging dùng `OTP_SENDER=console`.
- `expires_in` của Zalo là **chuỗi**: khai báo `z.number()` thuần sẽ lỗi, phải dùng `z.coerce.number()`.
- SĐT không có Zalo thì không nhận được OTP. Cần phương án dự phòng (SMS) → xem [Mở rộng sau](04-ZALO-MINI-APP.md#mo-rong).

**Test:**

**`tests/helpers.ts`:**

- **`export class FakeOtpSender implements OtpSender`**: sender giả, không gửi gì, chỉ lưu mã để test đọc lại.
  - `readonly sent: { phone: string; code: string }[] = []`; `fail = false`.
  - `send = async (phone: string, code: string) => { ... }`: `this.fail` → `throw new Error("ZNS down")` (giả lập Zalo lỗi); không thì `this.sent.push({ phone, code })`.
  - `lastCode = (phone: string): string => { ... }`: `this.sent.filter((m) => m.phone === phone).at(-1)?.code`, không có thì `throw new Error(...)`. Test dùng để "đọc tin nhắn" lấy mã.
- **`export const testApp = (overrides: Partial<AppDeps> = {}) => { ... }`**: tạo thêm `const otp = new FakeOtpSender()`, gọi `createApp({ mailer, providers: [google], otpSender: otp, ...overrides })`, trả `{ app, mailer, google, otp }`.
- **`export const resetDb = async () => { ... }`**: `TRUNCATE users, otp_codes, zalo_oa_tokens CASCADE`.
- Các helper khác của file (`FakeMailer`, `FakeProvider`, `registerUser`, `makeAdmin`) cũng ở dạng arrow như phase 1, 2. `new FakeProvider(ProviderName.GOOGLE)` dùng enum, không viết `"google"`.
- Test so mã lỗi bằng enum: `expect(res.body.error.code).toBe(ErrorCode.OTP_COOLDOWN)` (import `ErrorCode` từ `@/errors`).

**`tests/phone.test.ts`** (`beforeEach`: `resetDb()`, `otp.sent.length = 0`, `otp.fail = false`; helper `sendOtp(phone = "0912345678")`, `verifyOtp(code, phone = "0912345678")`; `skipCooldown()` lùi `created_at` của mọi mã 61 giây):

| Ca | Mong đợi |
| --- | --- |
| `normalizeVnPhone` với `0912345678`, `+84 912 345 678`, `84-912-345-678` | `84912345678`; `0381234567` → `84381234567` |
| `normalizeVnPhone` với `0123`, `0212345678` (số bàn), `09123456789` (11 số), `abc` | `null` |
| Gửi mã → nhập đúng | `{ expiresIn: 300, resendAfter: 60 }`, mã 6 số; verify → `isNewUser: true`, `phone: "84912345678"`, `email: null`, `name: "Người dùng 5678"` |
| Lần sau đăng nhập (viết số dạng `+84...`, sau `skipCooldown()`) | Cùng user, `isNewUser: false` |
| Đọc `code_hash` trong DB | 64 ký tự hex, không chứa mã |
| Dùng 1 mã 2 lần | Lần 2 `400` |
| Sai 5 lần rồi nhập mã đúng | `400` |
| Mã hết hạn (sửa `expires_at` về quá khứ) | `400` |
| Gửi lại trong 60 giây | `429 OTP_COOLDOWN`; sau `skipCooldown()` gửi lại thì mã cũ `400`, mã mới dùng được |
| Gửi 6 lần trong 1 giờ | Lần 6 `429 OTP_LIMIT` |
| 2 request gửi mã **song song** cùng SĐT (`Promise.all`) | Status sắp xếp lại là `[200, 429]`, `otp.sent` chỉ có **1** mã |
| `otp.fail = true` rồi gửi | `503 OTP_SEND_FAILED`; tắt `fail` → gửi lại được ngay (không dính cooldown) |
| SĐT sai (`12345`) | `422` |
| User email gắn SĐT → đăng nhập bằng SĐT | Ra đúng user đó |
| Gắn SĐT đã thuộc người khác | `409`, **không gửi tin** (`otp.sent.length` không đổi) |
| Dùng mã `login` để gắn SĐT | `400` |
| `testApp({ authRateLimitMax: 3 })`: 1 user gọi `POST /api/me/phone/otp` với 4 SĐT khác nhau | 3 lần đầu `200`, lần 4 `429 TOO_MANY_REQUESTS` (giới hạn theo IP) |
| Gỡ SĐT khi SĐT là cách đăng nhập duy nhất | `400 LAST_LOGIN_METHOD`; user có email + mật khẩu → `204` |
| User chỉ có SĐT đặt mật khẩu | `400 EMAIL_REQUIRED` |

**`tests/zns.test.ts`**: giả `fetch` bằng `vi.spyOn(globalThis, "fetch")`, khôi phục sau mỗi test. Helper `mockZalo(znsReplies = [0])`: URL `oauth.zaloapp.com` trả lần lượt `at-1`/`rt-1`, `at-2`/`rt-2`... (`expires_in` dạng chuỗi); URL khác (ZNS) trả `error` lấy lần lượt từ `znsReplies` (hết thì `0`). `config`: `appId: "app-1"`, `appSecret: "secret-1"`, `initialRefreshToken: "rt-0"`.

| Ca | Mong đợi |
| --- | --- |
| `ZaloOaTokenStore` lần đầu | Body đúng `refresh_token=rt-0&app_id=app-1&grant_type=refresh_token`, header `secret_key`; DB lưu refresh token **mới** (`rt-1`) |
| 5 lời gọi `getAccessToken` cùng lúc + 1 lời gọi sau | `fetch` chỉ được gọi 1 lần |
| Tạo instance mới (giả lập restart) | Đọc token trong DB, không refresh |
| Token trong DB còn 1 phút | Refresh bằng refresh token **mới nhất trong DB** (`rt-1`, không phải `rt-0`) |
| Zalo trả lỗi khi refresh | Ném lỗi, bảng vẫn rỗng |
| `ZnsOtpSender` gửi bình thường | Đúng URL, header `access_token`, body có `tracking_id` 32 ký tự hex |
| ZNS trả `-118` | Ném `ZnsError`, message có `-118` |
| ZNS trả `-124` rồi `0` | Thứ tự gọi: `oauth → zns → oauth → zns` |
| ZNS trả `-124` hai lần liền | Ném `ZnsError` (message có `-124`), không lặp vô hạn |

**`tests/google.test.ts`:** test "Google không xác minh email → 400 `EMAIL_NOT_VERIFIED`" của phase 2 đổi thành: Google không xác minh email → **tạo user mới** với `email: null`, không gộp với user trùng email.

**Thử bằng tay (không cần Zalo):** `OTP_SENDER=console`, chạy `pnpm dev`, gọi `POST /api/auth/phone/otp { "phone": "0912345678" }`, đọc mã trong log (field `otp`), rồi gọi `POST /api/auth/phone/verify { "phone": "0912345678", "code": "<mã>" }` → `200` kèm `isNewUser: true`.

---

# PHẦN 2. CODE ĐÁP ÁN

Chỉ liệt kê file **mới hoặc có sửa**, nội dung là **cả file** tại cuối bước. Test được thu gọn, bấm để mở.

<a id="p2-b8"></a>

## Bước 8. SĐT + OTP qua Zalo ZNS

Thứ tự viết: `.env.example` → `src/config/env.ts` → `src/errors.ts` → `migrations/004_phone_otp.sql` → `src/lib/phone.ts` → `src/lib/http.ts` → `src/modules/users/users.repo.ts` → `src/modules/otp/otp.repo.ts` → `src/modules/otp/otp-sender.ts` → `src/modules/otp/zalo-oa-token.ts` → `src/modules/otp/zns-otp-sender.ts` → `src/modules/otp/otp.service.ts` → `src/modules/auth/auth.schema.ts` → `src/modules/auth/auth.service.ts` → `src/modules/auth/auth.routes.ts` → `src/modules/me/me.service.ts` → `src/modules/me/me.routes.ts` → `src/app.ts`

**`.env.example`**

```bash
NODE_ENV=development
PORT=3000
LOG_LEVEL=debug
CORS_ORIGIN=*
DATABASE_URL=postgres://app:app@localhost:5435/auth
# Tạo bằng: node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
JWT_SECRET=change-me-change-me-change-me-change-me
ACCESS_TOKEN_TTL_MINUTES=15
REFRESH_TOKEN_TTL_DAYS=30
# Link trong email trỏ về web/mini-app: <APP_URL>/verify-email?token=...
APP_URL=http://localhost:5173
# Số lần gọi tối đa / 15 phút / IP cho login, register, quên mật khẩu...
AUTH_RATE_LIMIT_MAX=10
# Số proxy đứng trước app (Caddy/Nginx = 1). Sai số này thì req.ip sai -> rate limit sai.
TRUST_PROXY=0
# Dev: Mailpit trong docker-compose (xem thư ở http://localhost:8025)
SMTP_HOST=localhost
SMTP_PORT=1025
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
MAIL_FROM="Rian <no-reply@rian.tech>"
# Phase 2. Client ID OAuth của Google (Web, Android, iOS...), cách nhau bằng dấu phẩy. Bỏ trống = tắt login Google.
GOOGLE_CLIENT_IDS=
# Phase 3. Mã OTP lưu dạng HMAC với khoá này (khác JWT_SECRET).
OTP_SECRET=change-me-otp-change-me-otp-change-me-otp
# console = in mã ra log (dev). zns = gửi qua Zalo ZNS (prod).
OTP_SENDER=console
# Zalo app (developers.zalo.me) gắn với Official Account, dùng để gửi ZNS. Mini App (phase 4) có secret riêng.
ZALO_APP_ID=
ZALO_APP_SECRET=
# Refresh token OA lấy lần đầu bằng tay. Chỉ dùng 1 lần để nạp vào DB, sau đó server tự xoay.
ZALO_OA_REFRESH_TOKEN=
ZNS_OTP_TEMPLATE_ID=
# Tên tham số chứa mã OTP trong template ZNS
ZNS_OTP_PARAM=otp
```

**`src/config/env.ts`**

```ts
import { z } from "zod";

/** Cách gửi mã OTP. Khai báo ngay trong env.ts: env.ts không được import module khác của app (logger lại import env). */
export enum OtpSenderKind {
  CONSOLE = "console",
  ZNS = "zns",
}

// "true"/"false" trong env là chuỗi; z.coerce.boolean() biến "false" thành true -> phải tự đổi.
const bool = z.enum(["true", "false"]).transform((v) => v === "true");
const csv = z
  .string()
  .default("")
  .transform((v) =>
    v
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(3000),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
    CORS_ORIGIN: z.string().default("*"),
    DATABASE_URL: z.string().min(1),
    JWT_SECRET: z.string().min(32, "JWT_SECRET phải dài ít nhất 32 ký tự"),
    ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(15),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
    APP_URL: z.url(),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    SMTP_HOST: z.string().default("localhost"),
    SMTP_PORT: z.coerce.number().int().positive().default(1025),
    SMTP_SECURE: bool.default(false), // true khi dùng cổng 465
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    MAIL_FROM: z.string().default("Rian <no-reply@rian.tech>"),
    GOOGLE_CLIENT_IDS: csv,
    OTP_SECRET: z.string().min(32, "OTP_SECRET phải dài ít nhất 32 ký tự"),
    OTP_SENDER: z.enum(OtpSenderKind).default(OtpSenderKind.CONSOLE),
    ZALO_APP_ID: z.string().optional(),
    ZALO_APP_SECRET: z.string().optional(),
    ZALO_OA_REFRESH_TOKEN: z.string().optional(),
    ZNS_OTP_TEMPLATE_ID: z.string().optional(),
    ZNS_OTP_PARAM: z.string().default("otp"),
  })
  .superRefine((e, ctx) => {
    if (e.NODE_ENV === "production" && e.OTP_SENDER === OtpSenderKind.CONSOLE) {
      ctx.addIssue({
        code: "custom",
        path: ["OTP_SENDER"],
        message: "Production không được in OTP ra log",
      });
    }
    if (e.OTP_SENDER === OtpSenderKind.ZNS) {
      for (const key of ["ZALO_APP_ID", "ZALO_APP_SECRET", "ZNS_OTP_TEMPLATE_ID"] as const) {
        if (!e[key])
          ctx.addIssue({ code: "custom", path: [key], message: "Bắt buộc khi OTP_SENDER=zns" });
      }
    }
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment variables:", z.prettifyError(parsed.error));
  process.exit(1);
}

export const env = parsed.data;
```

**`src/errors.ts`**

```ts
/** Mọi mã lỗi API trả về (`error.code`). Client switch theo mã này. Khai báo trước các lớp lỗi (enum không hoist). */
export enum ErrorCode {
  // Chung
  APP_ERROR = "APP_ERROR",
  VALIDATION_ERROR = "VALIDATION_ERROR",
  INVALID_JSON = "INVALID_JSON",
  INTERNAL_ERROR = "INTERNAL_ERROR",
  BAD_REQUEST = "BAD_REQUEST",
  UNAUTHORIZED = "UNAUTHORIZED",
  FORBIDDEN = "FORBIDDEN",
  NOT_FOUND = "NOT_FOUND",
  CONFLICT = "CONFLICT",
  TOO_MANY_REQUESTS = "TOO_MANY_REQUESTS",
  SERVICE_UNAVAILABLE = "SERVICE_UNAVAILABLE",
  // Phase 1
  EMAIL_TAKEN = "EMAIL_TAKEN",
  INVALID_CREDENTIALS = "INVALID_CREDENTIALS",
  INVALID_TOKEN = "INVALID_TOKEN",
  USER_NOT_FOUND = "USER_NOT_FOUND",
  INVALID_REFRESH_TOKEN = "INVALID_REFRESH_TOKEN",
  REFRESH_TOKEN_REUSED = "REFRESH_TOKEN_REUSED",
  SESSION_NOT_FOUND = "SESSION_NOT_FOUND",
  WRONG_PASSWORD = "WRONG_PASSWORD",
  EMAIL_ALREADY_VERIFIED = "EMAIL_ALREADY_VERIFIED",
  CANNOT_CHANGE_OWN_ROLE = "CANNOT_CHANGE_OWN_ROLE",
  // Phase 2
  INVALID_PROVIDER_TOKEN = "INVALID_PROVIDER_TOKEN",
  UNKNOWN_PROVIDER = "UNKNOWN_PROVIDER",
  PROVIDER_ALREADY_LINKED = "PROVIDER_ALREADY_LINKED",
  IDENTITY_IN_USE = "IDENTITY_IN_USE",
  IDENTITY_NOT_FOUND = "IDENTITY_NOT_FOUND",
  LAST_LOGIN_METHOD = "LAST_LOGIN_METHOD",
  // Phase 3
  NO_EMAIL = "NO_EMAIL",
  EMAIL_REQUIRED = "EMAIL_REQUIRED",
  OTP_COOLDOWN = "OTP_COOLDOWN",
  OTP_LIMIT = "OTP_LIMIT",
  OTP_SEND_FAILED = "OTP_SEND_FAILED",
  OTP_INVALID = "OTP_INVALID",
  PHONE_ALREADY_LINKED = "PHONE_ALREADY_LINKED",
  PHONE_IN_USE = "PHONE_IN_USE",
  PHONE_NOT_FOUND = "PHONE_NOT_FOUND",
}

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code: ErrorCode = ErrorCode.APP_ERROR,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class BadRequestError extends AppError {
  constructor(message = "Bad request", code = ErrorCode.BAD_REQUEST) {
    super(400, message, code);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Authentication required", code = ErrorCode.UNAUTHORIZED) {
    super(401, message, code);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Forbidden", code = ErrorCode.FORBIDDEN) {
    super(403, message, code);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Not found", code = ErrorCode.NOT_FOUND) {
    super(404, message, code);
  }
}

export class ConflictError extends AppError {
  constructor(message = "Conflict", code = ErrorCode.CONFLICT) {
    super(409, message, code);
  }
}

export class TooManyRequestsError extends AppError {
  constructor(message = "Too many requests", code = ErrorCode.TOO_MANY_REQUESTS) {
    super(429, message, code);
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message = "Service unavailable", code = ErrorCode.SERVICE_UNAVAILABLE) {
    super(503, message, code);
  }
}
```

**`migrations/004_phone_otp.sql`**

```sql
-- User đăng ký bằng SĐT (hoặc Zalo) có thể không có email.
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
-- Dạng 84xxxxxxxxx. Chỉ ghi vào khi đã xác minh bằng OTP (hoặc Zalo xác nhận) -> không cần cột verified_at.
ALTER TABLE users ADD COLUMN phone TEXT UNIQUE;

CREATE TABLE otp_codes (
  id           BIGSERIAL PRIMARY KEY,
  phone        TEXT NOT NULL,
  purpose      TEXT NOT NULL CHECK (purpose IN ('login', 'link')),
  code_hash    TEXT NOT NULL,                       -- HMAC, không lưu mã gốc
  attempts     INT NOT NULL DEFAULT 0,              -- số lần nhập
  expires_at   TIMESTAMPTZ NOT NULL,
  consumed_at  TIMESTAMPTZ,                         -- đã dùng / bị huỷ
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX otp_codes_lookup ON otp_codes (phone, purpose, created_at DESC);

-- Token của Zalo Official Account để gọi ZNS. Chỉ có đúng 1 dòng (id = 1).
CREATE TABLE zalo_oa_tokens (
  id             INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  access_token   TEXT NOT NULL,
  refresh_token  TEXT NOT NULL,
  expires_at     TIMESTAMPTZ NOT NULL,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

**`src/lib/phone.ts`**

```ts
import { z } from "zod";

/**
 * Chuẩn hoá SĐT di động Việt Nam về dạng 84xxxxxxxxx (dạng ZNS và Zalo dùng).
 * Nhận: "0912345678", "+84 912 345 678", "84-912-345-678". Sai -> null.
 */
export const normalizeVnPhone = (input: string): string | null => {
  const compact = input.replace(/[\s.()-]/g, "");
  const m = compact.match(/^(?:\+?84|0)([35789]\d{8})$/);
  return m ? `84${m[1]}` : null;
};

export const phoneSchema = z
  .string()
  .max(20)
  .transform((v, ctx) => {
    const phone = normalizeVnPhone(v);
    if (!phone) {
      ctx.addIssue({ code: "custom", message: "Invalid Vietnamese mobile number" });
      return z.NEVER;
    }
    return phone;
  });
```

**`src/lib/http.ts`**

```ts
import type { z } from "zod";

/** fetch + timeout + kiểm tra status + parse JSON theo schema Zod. */
export const fetchJson = async <T>(
  url: string,
  schema: z.ZodType<T>,
  init: RequestInit = {},
  timeoutMs = 10_000,
): Promise<T> => {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
  return schema.parse(await res.json());
};
```

**`src/modules/users/users.repo.ts`**

```ts
import { type Db, pool } from "@/db/pool";

export enum Role {
  USER = "user",
  ADMIN = "admin",
}

export interface UserRow {
  id: string;
  email: string | null; // null = đăng ký bằng SĐT/Zalo
  email_verified_at: Date | null;
  password_hash: string | null; // null = chỉ đăng nhập bằng Google/Zalo...
  name: string;
  avatar_url: string | null;
  phone: string | null; // 84xxxxxxxxx, chỉ có khi đã xác minh
  role: Role;
  created_at: Date;
  updated_at: Date;
}

/** Dạng trả cho client. Không bao giờ trả password_hash. */
export const toPublicUser = (u: UserRow) => ({
  id: u.id,
  email: u.email,
  emailVerified: u.email_verified_at !== null,
  phone: u.phone,
  name: u.name,
  avatarUrl: u.avatar_url,
  role: u.role,
  hasPassword: u.password_hash !== null,
  createdAt: u.created_at,
});
export type PublicUser = ReturnType<typeof toPublicUser>;

export const usersRepo = {
  findById: async (id: string, db: Db = pool): Promise<UserRow | undefined> => {
    const { rows } = await db.query<UserRow>("SELECT * FROM users WHERE id = $1", [id]);
    return rows[0];
  },

  findByEmail: async (email: string, db: Db = pool): Promise<UserRow | undefined> => {
    const { rows } = await db.query<UserRow>("SELECT * FROM users WHERE email = $1", [email]);
    return rows[0];
  },

  findByPhone: async (phone: string, db: Db = pool): Promise<UserRow | undefined> => {
    const { rows } = await db.query<UserRow>("SELECT * FROM users WHERE phone = $1", [phone]);
    return rows[0];
  },

  create: async (
    input: {
      email: string | null;
      phone?: string;
      passwordHash: string | null;
      name: string;
      avatarUrl?: string;
      emailVerified?: boolean; // true khi provider đã xác minh email (Google)
    },
    db: Db = pool,
  ): Promise<UserRow> => {
    const { rows } = await db.query<UserRow>(
      `INSERT INTO users (email, password_hash, name, avatar_url, email_verified_at, phone)
       VALUES ($1, $2, $3, $4, CASE WHEN $5::boolean THEN now() END, $6)
       RETURNING *`,
      [
        input.email,
        input.passwordHash,
        input.name,
        input.avatarUrl ?? null,
        input.emailVerified ?? false,
        input.phone ?? null,
      ],
    );
    return rows[0] as UserRow;
  },

  /** Chỉ cập nhật field được truyền. `avatarUrl: null` = xoá ảnh. */
  updateProfile: async (
    id: string,
    input: { name?: string; avatarUrl?: string | null },
  ): Promise<UserRow | undefined> => {
    const { rows } = await pool.query<UserRow>(
      `UPDATE users
          SET name = COALESCE($2, name),
              avatar_url = CASE WHEN $3::boolean THEN $4 ELSE avatar_url END,
              updated_at = now()
        WHERE id = $1
       RETURNING *`,
      [id, input.name ?? null, input.avatarUrl !== undefined, input.avatarUrl ?? null],
    );
    return rows[0];
  },

  updatePassword: async (id: string, passwordHash: string | null, db: Db = pool): Promise<void> => {
    await db.query("UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1", [
      id,
      passwordHash,
    ]);
  },

  /** Gọi nhiều lần không sao: đã xác minh rồi thì giữ nguyên thời điểm cũ. */
  markEmailVerified: async (id: string, db: Db = pool): Promise<void> => {
    await db.query(
      "UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()), updated_at = now() WHERE id = $1",
      [id],
    );
  },

  /** null = gỡ SĐT. Trùng SĐT user khác -> lỗi UNIQUE (23505). */
  setPhone: async (id: string, phone: string | null, db: Db = pool): Promise<void> => {
    await db.query("UPDATE users SET phone = $2, updated_at = now() WHERE id = $1", [id, phone]);
  },

  setRole: async (id: string, role: Role): Promise<UserRow | undefined> => {
    const { rows } = await pool.query<UserRow>(
      "UPDATE users SET role = $2, updated_at = now() WHERE id = $1 RETURNING *",
      [id, role],
    );
    return rows[0];
  },

  /** Phân trang + tìm theo email/tên. Dùng strpos thay LIKE để khỏi phải escape % và _. */
  list: async (input: { limit: number; offset: number; q?: string }) => {
    const where =
      "($1::text IS NULL OR strpos(lower(email), lower($1)) > 0 OR strpos(lower(name), lower($1)) > 0 OR strpos(phone, $1) > 0)";
    const [items, total] = await Promise.all([
      pool.query<UserRow>(
        `SELECT * FROM users WHERE ${where} ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
        [input.q ?? null, input.limit, input.offset],
      ),
      pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM users WHERE ${where}`, [
        input.q ?? null,
      ]),
    ]);
    return { items: items.rows, total: total.rows[0]?.n ?? 0 };
  },

  /** Xoá hẳn. sessions (và các bảng con sau này) tự xoá theo nhờ ON DELETE CASCADE. */
  delete: async (id: string): Promise<void> => {
    await pool.query("DELETE FROM users WHERE id = $1", [id]);
  },
};
```

**`src/modules/otp/otp.repo.ts`**

```ts
import { type Db, pool } from "@/db/pool";

/** Mã dùng để đăng nhập hay để gắn SĐT. Giá trị phải khớp CHECK của cột otp_codes.purpose. */
export enum OtpPurpose {
  LOGIN = "login",
  LINK = "link",
}

export const otpRepo = {
  /** Huỷ mã cũ còn hiệu lực rồi tạo mã mới. Trả id mã mới. */
  replace: async (
    input: { phone: string; purpose: OtpPurpose; codeHash: string; ttlSeconds: number },
    db: Db = pool,
  ): Promise<string> => {
    await db.query(
      `UPDATE otp_codes SET consumed_at = now()
        WHERE phone = $1 AND purpose = $2 AND consumed_at IS NULL`,
      [input.phone, input.purpose],
    );
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO otp_codes (phone, purpose, code_hash, expires_at)
       VALUES ($1, $2, $3, now() + make_interval(secs => $4))
       RETURNING id`,
      [input.phone, input.purpose, input.codeHash, input.ttlSeconds],
    );
    return (rows[0] as { id: string }).id;
  },

  delete: async (id: string): Promise<void> => {
    await pool.query("DELETE FROM otp_codes WHERE id = $1", [id]);
  },

  /**
   * Khoá theo SĐT tới hết transaction (phải truyền `tx`). Request gửi mã khác cho cùng SĐT
   * phải chờ, nên không có 2 request cùng lọt qua bước kiểm tra cooldown / giới hạn giờ.
   */
  lockPhone: async (phone: string, db: Db): Promise<void> => {
    await db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [phone]);
  },

  /** Mã gần nhất + số mã đã gửi trong 1 giờ qua (cho cả 2 mục đích: tính chung chi phí SMS). */
  sendStats: async (
    phone: string,
    db: Db = pool,
  ): Promise<{ lastAt: Date | null; lastHour: number }> => {
    const { rows } = await db.query<{ last_at: Date | null; last_hour: number }>(
      `SELECT max(created_at) AS last_at,
              count(*) FILTER (WHERE created_at > now() - interval '1 hour')::int AS last_hour
         FROM otp_codes WHERE phone = $1`,
      [phone],
    );
    const r = rows[0];
    return { lastAt: r?.last_at ?? null, lastHour: r?.last_hour ?? 0 };
  },

  /**
   * Tăng attempts của mã còn hiệu lực mới nhất và trả nó về, trong 1 câu UPDATE.
   * Đã hết lượt (attempts >= max) thì không trả gì -> đoán song song cũng không vượt max.
   */
  attempt: async (
    phone: string,
    purpose: OtpPurpose,
    maxAttempts: number,
  ): Promise<{ id: string; code_hash: string; attempts: number } | undefined> => {
    const { rows } = await pool.query<{ id: string; code_hash: string; attempts: number }>(
      `UPDATE otp_codes SET attempts = attempts + 1
        WHERE id = (
          SELECT id FROM otp_codes
           WHERE phone = $1 AND purpose = $2 AND consumed_at IS NULL AND expires_at > now()
           ORDER BY created_at DESC LIMIT 1
        ) AND attempts < $3
       RETURNING id, code_hash, attempts`,
      [phone, purpose, maxAttempts],
    );
    return rows[0];
  },

  /** Đánh dấu đã dùng. false = request khác vừa dùng mất rồi. */
  consume: async (id: string): Promise<boolean> => {
    const { rowCount } = await pool.query(
      "UPDATE otp_codes SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL",
      [id],
    );
    return rowCount === 1;
  },
};
```

**`src/modules/otp/otp-sender.ts`**

```ts
import { logger } from "@/config/logger";

/** Gửi mã OTP tới SĐT. Lỗi (hết quota, SĐT không có Zalo...) -> ném lỗi. */
export interface OtpSender {
  send: (phone: string, code: string) => Promise<void>;
}

/** Dev: in mã ra log thay vì gửi thật. env.ts chặn dùng cái này ở production. */
export class ConsoleOtpSender implements OtpSender {
  send = async (phone: string, code: string): Promise<void> => {
    logger.info({ phone, otp: code }, "OTP (console sender, not really sent)");
  };
}
```

**`src/modules/otp/zalo-oa-token.ts`**

```ts
import { z } from "zod";
import { logger } from "@/config/logger";
import { withTransaction } from "@/db/pool";
import { fetchJson } from "@/lib/http";

const TOKEN_URL = "https://oauth.zaloapp.com/v4/oa/access_token";
const EARLY_REFRESH_MS = 5 * 60_000; // refresh sớm 5 phút trước khi hết hạn

const TokenResponse = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.coerce.number().positive(), // Zalo trả chuỗi, vd "90000" (25 giờ)
});

interface Config {
  appId: string;
  appSecret: string;
  /** Chỉ dùng khi DB chưa có token (lần chạy đầu). */
  initialRefreshToken?: string;
}

/**
 * Giữ access token của Zalo OA (sống 25 giờ) và tự refresh.
 * Refresh token của Zalo CHỈ DÙNG ĐƯỢC 1 LẦN -> 2 nơi cùng refresh thì nơi chậm hơn
 * dùng token đã chết và mất luôn quyền. Vì vậy:
 * - lưu token trong DB (restart không mất, nhiều instance dùng chung);
 * - refresh trong transaction có `SELECT ... FOR UPDATE` (instance khác phải chờ);
 * - trong 1 process, nhiều lời gọi cùng lúc dùng chung 1 Promise (single-flight).
 */
export class ZaloOaTokenStore {
  private cached?: { token: string; expiresAt: number };
  private inflight?: Promise<string>;

  constructor(private readonly config: Config) {}

  /** `staleToken`: token vừa bị Zalo từ chối (-124) -> bắt buộc lấy token khác. */
  getAccessToken = async (staleToken?: string): Promise<string> => {
    const c = this.cached;
    if (c && c.token !== staleToken && c.expiresAt - EARLY_REFRESH_MS > Date.now()) return c.token;
    this.inflight ??= this.load(staleToken).finally(() => {
      this.inflight = undefined;
    });
    return this.inflight;
  };

  private load = (staleToken?: string): Promise<string> =>
    withTransaction(async (tx) => {
      const { rows } = await tx.query<{
        access_token: string;
        refresh_token: string;
        expires_at: Date;
      }>("SELECT * FROM zalo_oa_tokens WHERE id = 1 FOR UPDATE");
      const row = rows[0];
      // Instance khác vừa refresh xong trong lúc mình chờ khoá -> dùng luôn.
      if (
        row &&
        row.access_token !== staleToken &&
        row.expires_at.getTime() - EARLY_REFRESH_MS > Date.now()
      ) {
        this.cached = { token: row.access_token, expiresAt: row.expires_at.getTime() };
        return row.access_token;
      }

      const refreshToken = row?.refresh_token ?? this.config.initialRefreshToken;
      if (!refreshToken) throw new Error("No Zalo OA refresh token (set ZALO_OA_REFRESH_TOKEN)");

      const t = await fetchJson(TOKEN_URL, TokenResponse, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          secret_key: this.config.appSecret,
        },
        body: new URLSearchParams({
          refresh_token: refreshToken,
          app_id: this.config.appId,
          grant_type: "refresh_token",
        }),
      });
      const expiresAt = new Date(Date.now() + t.expires_in * 1000);
      // Phải lưu refresh token MỚI ngay: cái cũ vừa hết hiệu lực.
      await tx.query(
        `INSERT INTO zalo_oa_tokens (id, access_token, refresh_token, expires_at, updated_at)
         VALUES (1, $1, $2, $3, now())
         ON CONFLICT (id) DO UPDATE
           SET access_token = $1, refresh_token = $2, expires_at = $3, updated_at = now()`,
        [t.access_token, t.refresh_token, expiresAt],
      );
      logger.info({ expiresAt }, "Zalo OA token refreshed");
      this.cached = { token: t.access_token, expiresAt: expiresAt.getTime() };
      return t.access_token;
    });
}
```

**`src/modules/otp/zns-otp-sender.ts`**

```ts
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { fetchJson } from "@/lib/http";
import type { OtpSender } from "./otp-sender";
import type { ZaloOaTokenStore } from "./zalo-oa-token";

const ZNS_URL = "https://business.openapi.zalo.me/message/template";
const TOKEN_INVALID = -124;

// Thành công: { error: 0, message: "Success", data: { msg_id, sent_time, quota } }
const ZnsResponse = z.object({ error: z.number(), message: z.string().optional() });
type ZnsResponse = z.infer<typeof ZnsResponse>;

export class ZnsError extends Error {
  constructor(
    readonly zaloCode: number,
    message?: string,
  ) {
    super(`ZNS error ${zaloCode}: ${message ?? "unknown"}`);
  }
}

/**
 * Gửi OTP qua Zalo Notification Service (tin template, gửi theo SĐT).
 * Cần: OA đã duyệt + template loại "Xác thực" (OTP) đã duyệt + tài khoản ZNS còn tiền.
 */
export class ZnsOtpSender implements OtpSender {
  constructor(
    private readonly tokens: ZaloOaTokenStore,
    private readonly config: { templateId: string; otpParam: string },
  ) {}

  send = async (phone: string, code: string): Promise<void> => {
    const token = await this.tokens.getAccessToken();
    let res = await this.post(token, phone, code);
    if (res.error === TOKEN_INVALID) {
      // Token bị thu hồi / hết hạn sớm: lấy token mới rồi thử lại đúng 1 lần.
      res = await this.post(await this.tokens.getAccessToken(token), phone, code);
    }
    if (res.error !== 0) throw new ZnsError(res.error, res.message);
  };

  private post = (accessToken: string, phone: string, code: string): Promise<ZnsResponse> =>
    fetchJson(ZNS_URL, ZnsResponse, {
      method: "POST",
      headers: { "Content-Type": "application/json", access_token: accessToken },
      body: JSON.stringify({
        phone,
        template_id: this.config.templateId,
        template_data: { [this.config.otpParam]: code },
        // Bắt buộc, <= 48 ký tự, không ký tự đặc biệt. Dùng để tra cứu khi khiếu nại.
        tracking_id: randomUUID().replaceAll("-", ""),
      }),
    });
}
```

**`src/modules/otp/otp.service.ts`**

```ts
import { createHmac, randomInt } from "node:crypto";
import { env } from "@/config/env";
import { logger } from "@/config/logger";
import { withTransaction } from "@/db/pool";
import {
  BadRequestError,
  ErrorCode,
  ServiceUnavailableError,
  TooManyRequestsError,
} from "@/errors";
import { safeEqual } from "@/lib/crypto";
import { type OtpPurpose, otpRepo } from "./otp.repo";
import type { OtpSender } from "./otp-sender";

export const OTP_TTL_SECONDS = 5 * 60;
export const OTP_RESEND_SECONDS = 60;
const MAX_SENDS_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;

/**
 * Mã 6 số chỉ có 1 triệu khả năng -> SHA-256 thuần dò ngược được ngay nếu lộ DB.
 * HMAC với khoá bí mật (không nằm trong DB) thì không dò được.
 * Gắn phone + purpose vào: mã của SĐT này / mục đích này không dùng cho cái khác được.
 */
const hashOtp = (phone: string, purpose: OtpPurpose, code: string): string =>
  createHmac("sha256", env.OTP_SECRET).update(`${phone}:${purpose}:${code}`).digest("hex");

export class OtpService {
  constructor(private readonly sender: OtpSender) {}

  send = async (phone: string, purpose: OtpPurpose) => {
    const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
    const id = await withTransaction(async (tx) => {
      // Kiểm tra rồi mới tạo mã: phải khoá SĐT, không thì 2 request song song cùng qua kiểm tra.
      await otpRepo.lockPhone(phone, tx);
      // Mỗi tin ZNS/SMS tốn tiền -> giới hạn theo SĐT (rate limit theo IP ở route là chưa đủ).
      const { lastAt, lastHour } = await otpRepo.sendStats(phone, tx);
      if (lastAt && Date.now() - lastAt.getTime() < OTP_RESEND_SECONDS * 1000) {
        throw new TooManyRequestsError(
          "Please wait before requesting a new code",
          ErrorCode.OTP_COOLDOWN,
        );
      }
      if (lastHour >= MAX_SENDS_PER_HOUR) {
        throw new TooManyRequestsError(
          "Too many codes requested, try again later",
          ErrorCode.OTP_LIMIT,
        );
      }
      return otpRepo.replace(
        { phone, purpose, codeHash: hashOtp(phone, purpose, code), ttlSeconds: OTP_TTL_SECONDS },
        tx,
      );
    });
    // Gửi tin NGOÀI transaction: không giữ khoá + connection trong lúc chờ Zalo (vài giây).
    try {
      await this.sender.send(phone, code);
    } catch (err) {
      // Gửi không được thì xoá mã: không tính vào cooldown, user bấm gửi lại được ngay.
      await otpRepo.delete(id);
      logger.error({ err, phone }, "Send OTP failed");
      throw new ServiceUnavailableError(
        "Could not send verification code",
        ErrorCode.OTP_SEND_FAILED,
      );
    }
    return { expiresIn: OTP_TTL_SECONDS, resendAfter: OTP_RESEND_SECONDS };
  };

  /** Đúng -> mã bị đánh dấu đã dùng. Sai / hết hạn / hết lượt -> 400 OTP_INVALID. */
  verify = async (phone: string, purpose: OtpPurpose, code: string): Promise<void> => {
    const row = await otpRepo.attempt(phone, purpose, MAX_ATTEMPTS);
    const invalid = new BadRequestError("Invalid or expired code", ErrorCode.OTP_INVALID);
    if (!row) throw invalid;
    if (!safeEqual(row.code_hash, hashOtp(phone, purpose, code))) throw invalid;
    // 2 request đúng mã cùng lúc: chỉ 1 cái consume được.
    if (!(await otpRepo.consume(row.id))) throw invalid;
  };
}
```

**`src/modules/auth/auth.schema.ts`**

```ts
import { z } from "zod";
import { phoneSchema } from "@/lib/phone";

const email = z
  .email()
  .max(254)
  .transform((e) => e.toLowerCase());
export const passwordSchema = z.string().min(8).max(128);
const oneTimeToken = z.string().min(1).max(200);

export const registerSchema = z.object({
  email,
  password: passwordSchema,
  name: z.string().trim().min(1).max(100),
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(128),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1).max(200),
});

export const verifyEmailSchema = z.object({ token: oneTimeToken });

export const forgotPasswordSchema = z.object({ email });

export const resetPasswordSchema = z.object({
  token: oneTimeToken,
  newPassword: passwordSchema,
});

export const phoneOtpSchema = z.object({ phone: phoneSchema });

export const phoneVerifySchema = z.object({
  phone: phoneSchema,
  code: z.string().regex(/^\d{6}$/, "Code must be 6 digits"),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
```

**`src/modules/auth/auth.service.ts`**

```ts
import { logger } from "@/config/logger";
import { type Db, withTransaction } from "@/db/pool";
import {
  BadRequestError,
  ConflictError,
  ErrorCode,
  TooManyRequestsError,
  UnauthorizedError,
} from "@/errors";
import { randomToken, sha256 } from "@/lib/crypto";
import type { Mailer, MailMessage } from "@/lib/mailer";
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword } from "@/lib/password";
import { OtpPurpose } from "@/modules/otp/otp.repo";
import type { OtpService } from "@/modules/otp/otp.service";
import { toPublicUser, type UserRow, usersRepo } from "@/modules/users/users.repo";
import type { LoginInput, RegisterInput, ResetPasswordInput } from "./auth.schema";
import { resetPasswordMessage, verifyEmailMessage } from "./emails";
import { identitiesRepo } from "./identities.repo";
import {
  type ExternalProfile,
  findProvider,
  type IdentityProvider,
} from "./providers/identity-provider";
import { type ClientInfo, startSession } from "./session.service";
import { sessionsRepo } from "./sessions.repo";
import { TokenPurpose, userTokensRepo } from "./user-tokens.repo";

const PG_UNIQUE_VIOLATION = "23505";
const isUniqueViolation = (err: unknown) => (err as { code?: string }).code === PG_UNIQUE_VIOLATION;
const VERIFY_TTL_MINUTES = 24 * 60;
const RESET_TTL_MINUTES = 30;
const RESEND_COOLDOWN_MS = 60_000;

export interface AuthDeps {
  mailer: Mailer;
  providers: IdentityProvider[];
  otp: OtpService;
}

export class AuthService {
  constructor(private readonly deps: AuthDeps) {}

  register = async (input: RegisterInput, client: ClientInfo) => {
    const passwordHash = await hashPassword(input.password);
    let user: UserRow;
    try {
      user = await usersRepo.create({ email: input.email, passwordHash, name: input.name });
    } catch (err) {
      // Dựa vào UNIQUE của DB (an toàn khi 2 request đăng ký cùng lúc), không check-rồi-insert.
      if (isUniqueViolation(err))
        throw new ConflictError("Email already registered", ErrorCode.EMAIL_TAKEN);
      throw err;
    }
    await this.sendVerification(user);
    return { user: toPublicUser(user), tokens: await startSession(user, client) };
  };

  login = async (input: LoginInput, client: ClientInfo) => {
    const user = await usersRepo.findByEmail(input.email);
    // Không có user / user chưa đặt mật khẩu vẫn băm 1 lần -> thời gian trả lời như sai mật khẩu.
    const ok = await verifyPassword(
      input.password,
      user?.password_hash ?? (await DUMMY_PASSWORD_HASH),
    );
    // Cùng 1 lỗi cho mọi trường hợp: không cho biết email nào đã đăng ký.
    if (!user?.password_hash || !ok) {
      throw new UnauthorizedError("Invalid email or password", ErrorCode.INVALID_CREDENTIALS);
    }
    return { user: toPublicUser(user), tokens: await startSession(user, client) };
  };

  // ---------- Đăng nhập bằng provider bên ngoài (Google, Zalo...) ----------

  loginWithProvider = async (providerName: string, body: unknown, client: ClientInfo) => {
    const profile = await findProvider(this.deps.providers, providerName).authenticate(body);
    let result: { user: UserRow; isNewUser: boolean };
    try {
      result = await withTransaction((tx) => this.findOrCreateUser(profile, tx));
    } catch (err) {
      // 2 request login lần đầu cùng lúc: request thua dính UNIQUE -> chạy lại sẽ tìm thấy user.
      if (!isUniqueViolation(err)) throw err;
      result = await withTransaction((tx) => this.findOrCreateUser(profile, tx));
    }
    return {
      user: toPublicUser(result.user),
      tokens: await startSession(result.user, client),
      isNewUser: result.isNewUser,
    };
  };

  /**
   * 1. Đã liên kết -> trả user đó.
   * 2. Email (đã được provider xác minh) trùng user có sẵn -> liên kết vào user đó.
   * 3. Không thì tạo user mới.
   */
  private findOrCreateUser = async (
    p: ExternalProfile,
    tx: Db,
  ): Promise<{ user: UserRow; isNewUser: boolean }> => {
    const identity = await identitiesRepo.touch(p.provider, p.providerUserId, tx);
    if (identity) {
      const user = await usersRepo.findById(identity.user_id, tx);
      if (user) return { user, isNewUser: false };
    }

    // Chỉ gộp theo email khi provider XÁC NHẬN email. Không thì ai cũng tạo được
    // 1 tài khoản Google/Zalo "giả" mang email của nạn nhân để chiếm tài khoản.
    const verifiedEmail = p.email && p.emailVerified ? p.email : undefined;
    const existing = verifiedEmail ? await usersRepo.findByEmail(verifiedEmail, tx) : undefined;
    if (existing) {
      if (!existing.email_verified_at) {
        // Tài khoản email+mật khẩu CHƯA xác minh: có thể do kẻ gian đăng ký trước bằng email
        // của nạn nhân. Chủ thật vừa chứng minh sở hữu email -> xoá mật khẩu + đá mọi phiên.
        await usersRepo.updatePassword(existing.id, null, tx);
        await usersRepo.markEmailVerified(existing.id, tx);
        await sessionsRepo.revokeAllForUser(existing.id, undefined, tx);
      }
      await this.attachIdentity(existing.id, p, tx);
      const user = (await usersRepo.findById(existing.id, tx)) as UserRow;
      return { user, isNewUser: false };
    }

    // Email chưa xác minh thì không lưu vào users.email (vẫn lưu ở identity để hiển thị).
    const user = await usersRepo.create(
      {
        email: verifiedEmail ?? null,
        passwordHash: null,
        name: p.name?.trim() || verifiedEmail?.split("@")[0] || "Người dùng",
        avatarUrl: p.avatarUrl,
        emailVerified: verifiedEmail !== undefined,
      },
      tx,
    );
    await identitiesRepo.create(
      { userId: user.id, provider: p.provider, providerUserId: p.providerUserId, email: p.email },
      tx,
    );
    return { user, isNewUser: true };
  };

  /**
   * Gắn tài khoản provider vào user CÓ SẴN (gộp theo email / SĐT).
   * User đó đã liên kết 1 tài khoản KHÁC cùng provider -> 409, không để UNIQUE (user_id, provider)
   * nổ thành 500. Ném lỗi trong transaction nên mọi thay đổi trước đó đều bị rollback.
   */
  private attachIdentity = async (userId: string, p: ExternalProfile, tx: Db) => {
    const linked = await identitiesRepo.listForUser(userId, tx);
    if (linked.some((i) => i.provider === p.provider)) {
      throw new ConflictError(
        `Already linked another ${p.provider} account`,
        ErrorCode.PROVIDER_ALREADY_LINKED,
      );
    }
    await identitiesRepo.create(
      { userId, provider: p.provider, providerUserId: p.providerUserId, email: p.email },
      tx,
    );
  };

  // ---------- Đăng nhập bằng SĐT + OTP ----------

  requestPhoneLogin = async (phone: string) => this.deps.otp.send(phone, OtpPurpose.LOGIN);

  /** Mã đúng -> đăng nhập; SĐT chưa có tài khoản thì tạo mới (đăng ký và đăng nhập là 1 bước). */
  loginWithPhone = async (phone: string, code: string, client: ClientInfo) => {
    await this.deps.otp.verify(phone, OtpPurpose.LOGIN, code);
    const { user, isNewUser } = await this.findOrCreateByPhone(phone);
    return { user: toPublicUser(user), tokens: await startSession(user, client), isNewUser };
  };

  private findOrCreateByPhone = async (
    phone: string,
  ): Promise<{ user: UserRow; isNewUser: boolean }> => {
    const found = await usersRepo.findByPhone(phone);
    if (found) return { user: found, isNewUser: false };
    try {
      const user = await usersRepo.create({
        email: null,
        phone,
        passwordHash: null,
        name: `Người dùng ${phone.slice(-4)}`,
      });
      return { user, isNewUser: true };
    } catch (err) {
      // Request khác vừa tạo user cho SĐT này.
      const raced = isUniqueViolation(err) ? await usersRepo.findByPhone(phone) : undefined;
      if (!raced) throw err;
      return { user: raced, isNewUser: false };
    }
  };

  // ---------- Xác minh email ----------

  verifyEmail = async (token: string) => {
    const userId = await userTokensRepo.consume(sha256(token), TokenPurpose.VERIFY_EMAIL);
    if (!userId) throw new BadRequestError("Invalid or expired link", ErrorCode.INVALID_TOKEN);
    await usersRepo.markEmailVerified(userId);
  };

  resendVerification = async (userId: string) => {
    const user = await usersRepo.findById(userId);
    if (!user) throw new UnauthorizedError();
    if (!user.email) throw new BadRequestError("Account has no email", ErrorCode.NO_EMAIL);
    if (user.email_verified_at) {
      throw new BadRequestError("Email already verified", ErrorCode.EMAIL_ALREADY_VERIFIED);
    }
    const last = await userTokensRepo.lastCreatedAt(userId, TokenPurpose.VERIFY_EMAIL);
    if (last && Date.now() - last.getTime() < RESEND_COOLDOWN_MS) {
      throw new TooManyRequestsError("Please wait before requesting another email");
    }
    await this.sendVerification(user);
  };

  private sendVerification = async (user: UserRow) => {
    if (!user.email) return;
    const email = user.email;
    const token = randomToken();
    await withTransaction(async (tx) => {
      await userTokensRepo.invalidateAll(user.id, TokenPurpose.VERIFY_EMAIL, tx); // link cũ hết hiệu lực
      await userTokensRepo.create(
        {
          userId: user.id,
          purpose: TokenPurpose.VERIFY_EMAIL,
          tokenHash: sha256(token),
          ttlMinutes: VERIFY_TTL_MINUTES,
        },
        tx,
      );
    });
    this.sendInBackground(verifyEmailMessage(email, user.name, token));
  };

  // ---------- Quên / đặt lại mật khẩu ----------

  /** Luôn "thành công" dù email có tồn tại hay không: không cho dò email đã đăng ký. */
  forgotPassword = async (email: string) => {
    const user = await usersRepo.findByEmail(email);
    if (!user) return;
    const token = randomToken();
    await withTransaction(async (tx) => {
      await userTokensRepo.invalidateAll(user.id, TokenPurpose.RESET_PASSWORD, tx);
      await userTokensRepo.create(
        {
          userId: user.id,
          purpose: TokenPurpose.RESET_PASSWORD,
          tokenHash: sha256(token),
          ttlMinutes: RESET_TTL_MINUTES,
        },
        tx,
      );
    });
    this.sendInBackground(resetPasswordMessage(email, user.name, token));
  };

  resetPassword = async (input: ResetPasswordInput) => {
    const hash = await hashPassword(input.newPassword);
    await withTransaction(async (tx) => {
      const userId = await userTokensRepo.consume(
        sha256(input.token),
        TokenPurpose.RESET_PASSWORD,
        tx,
      );
      if (!userId) throw new BadRequestError("Invalid or expired link", ErrorCode.INVALID_TOKEN);
      await usersRepo.updatePassword(userId, hash, tx);
      // Mở được link trong hộp thư = chứng minh sở hữu email.
      await usersRepo.markEmailVerified(userId, tx);
      // Có thể kẻ gian đang đăng nhập bằng mật khẩu cũ -> đá ra hết.
      await sessionsRepo.revokeAllForUser(userId, undefined, tx);
    });
  };

  /**
   * Không await việc gửi mail:
   * - SMTP chậm không làm chậm API;
   * - forgot-password trả lời nhanh như nhau dù email có tồn tại hay không.
   */
  private sendInBackground = (msg: MailMessage) => {
    this.deps.mailer
      .send(msg)
      .catch((err) => logger.error({ err, to: msg.to }, "Send mail failed"));
  };
}
```

**`src/modules/auth/auth.routes.ts`**

```ts
import { Router } from "express";
import { clientInfo, currentAuth, requireAuth } from "@/middleware/auth";
import { authRateLimit } from "@/middleware/rate-limit";
import {
  forgotPasswordSchema,
  loginSchema,
  phoneOtpSchema,
  phoneVerifySchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from "./auth.schema";
import type { AuthService } from "./auth.service";
import { endSession, refreshSession } from "./session.service";

export const authRouter = (service: AuthService, opts: { rateLimitMax: number }) => {
  const r = Router();
  // Tạo trong hàm (không phải biến module): mỗi app có bộ đếm riêng, test không ảnh hưởng nhau.
  const limit = authRateLimit(opts.rateLimitMax);

  r.post("/register", limit, async (req, res) => {
    res.status(201).json(await service.register(registerSchema.parse(req.body), clientInfo(req)));
  });

  r.post("/login", limit, async (req, res) => {
    res.json(await service.login(loginSchema.parse(req.body), clientInfo(req)));
  });

  // POST /api/auth/social/google  { idToken }
  r.post("/social/:provider", limit, async (req, res) => {
    res.json(
      await service.loginWithProvider(String(req.params.provider), req.body, clientInfo(req)),
    );
  });

  // Bước 1: gửi mã. Bước 2: nhập mã -> đăng nhập (chưa có tài khoản thì tự tạo).
  r.post("/phone/otp", limit, async (req, res) => {
    res.json(await service.requestPhoneLogin(phoneOtpSchema.parse(req.body).phone));
  });

  r.post("/phone/verify", limit, async (req, res) => {
    const { phone, code } = phoneVerifySchema.parse(req.body);
    res.json(await service.loginWithPhone(phone, code, clientInfo(req)));
  });

  r.post("/refresh", async (req, res) => {
    const { refreshToken } = refreshSchema.parse(req.body);
    res.json({ tokens: await refreshSession(refreshToken, clientInfo(req)) });
  });

  // Không cần access token: access token có thể đã hết hạn lúc người dùng bấm đăng xuất.
  r.post("/logout", async (req, res) => {
    await endSession(refreshSchema.parse(req.body).refreshToken);
    res.status(204).end();
  });

  // Web/mini-app mở link trong email, lấy token trên URL rồi POST lên đây.
  r.post("/email/verify", limit, async (req, res) => {
    await service.verifyEmail(verifyEmailSchema.parse(req.body).token);
    res.status(204).end();
  });

  r.post("/email/resend", requireAuth, async (req, res) => {
    await service.resendVerification(currentAuth(req).userId);
    res.status(204).end();
  });

  r.post("/password/forgot", limit, async (req, res) => {
    await service.forgotPassword(forgotPasswordSchema.parse(req.body).email);
    res.status(204).end();
  });

  r.post("/password/reset", limit, async (req, res) => {
    await service.resetPassword(resetPasswordSchema.parse(req.body));
    res.status(204).end();
  });

  return r;
};
```

**`src/modules/me/me.service.ts`**

```ts
import { withTransaction } from "@/db/pool";
import {
  BadRequestError,
  ConflictError,
  ErrorCode,
  NotFoundError,
  UnauthorizedError,
} from "@/errors";
import { hashPassword, verifyPassword } from "@/lib/password";
import type { IdentityRow } from "@/modules/auth/identities.repo";
import { identitiesRepo } from "@/modules/auth/identities.repo";
import {
  findProvider,
  type IdentityProvider,
  type ProviderName,
} from "@/modules/auth/providers/identity-provider";
import { sessionsRepo } from "@/modules/auth/sessions.repo";
import { OtpPurpose } from "@/modules/otp/otp.repo";
import type { OtpService } from "@/modules/otp/otp.service";
import { toPublicUser, type UserRow, usersRepo } from "@/modules/users/users.repo";
import type { ChangePasswordInput, DeleteAccountInput, UpdateProfileInput } from "./me.schema";

export interface MeDeps {
  providers: IdentityProvider[];
  otp: OtpService;
}

const isUniqueViolation = (err: unknown) => (err as { code?: string }).code === "23505";

/** Số cách user đang đăng nhập được. Mật khẩu mà không có email thì không dùng được. */
const loginMethodCount = (user: UserRow, identities: IdentityRow[]): number =>
  identities.length + (user.password_hash && user.email ? 1 : 0) + (user.phone ? 1 : 0);

export class MeService {
  constructor(private readonly deps: MeDeps) {}

  private getUser = async (userId: string): Promise<UserRow> => {
    const user = await usersRepo.findById(userId);
    // Token còn hạn nhưng user đã bị xoá.
    if (!user) throw new NotFoundError("User not found", ErrorCode.USER_NOT_FOUND);
    return user;
  };

  /** Profile + các cách đăng nhập đã liên kết (để màn "Tài khoản" hiện nút Liên kết/Huỷ). */
  getProfile = async (userId: string) => {
    const user = await this.getUser(userId);
    const identities = await identitiesRepo.listForUser(userId);
    return {
      ...toPublicUser(user),
      identities: identities.map((i) => ({
        provider: i.provider,
        email: i.email,
        linkedAt: i.created_at,
      })),
    };
  };

  updateProfile = async (userId: string, input: UpdateProfileInput) => {
    const user = await usersRepo.updateProfile(userId, input);
    if (!user) throw new NotFoundError("User not found", ErrorCode.USER_NOT_FOUND);
    return toPublicUser(user);
  };

  /**
   * Có mật khẩu: bắt nhập đúng mật khẩu cũ. Chưa có (user Google): đặt mật khẩu lần đầu.
   * Xong thì đăng xuất mọi thiết bị khác (phòng trường hợp mật khẩu cũ đã lộ).
   */
  changePassword = async (userId: string, currentSessionId: string, input: ChangePasswordInput) => {
    const user = await this.getUser(userId);
    // Đăng nhập bằng mật khẩu cần email -> user chỉ có SĐT/Zalo đặt mật khẩu cũng vô dụng.
    if (!user.email) {
      throw new BadRequestError("Add an email before setting a password", ErrorCode.EMAIL_REQUIRED);
    }
    if (user.password_hash) {
      const ok =
        input.currentPassword && (await verifyPassword(input.currentPassword, user.password_hash));
      if (!ok) throw new UnauthorizedError("Current password is incorrect", ErrorCode.WRONG_PASSWORD);
    }
    const hash = await hashPassword(input.newPassword);
    await withTransaction(async (tx) => {
      await usersRepo.updatePassword(userId, hash, tx);
      await sessionsRepo.revokeAllForUser(userId, currentSessionId, tx);
    });
  };

  /** Xoá tài khoản. Có mật khẩu thì bắt nhập lại: ai cầm được access token cũng không xoá được. */
  deleteAccount = async (userId: string, input: DeleteAccountInput) => {
    const user = await this.getUser(userId);
    if (user.password_hash) {
      const ok = input.password && (await verifyPassword(input.password, user.password_hash));
      if (!ok) throw new UnauthorizedError("Password is incorrect", ErrorCode.WRONG_PASSWORD);
    }
    await usersRepo.delete(userId);
  };

  // ---------- Liên kết Google/Zalo khi đang đăng nhập ----------

  linkProvider = async (userId: string, providerName: string, body: unknown) => {
    const profile = await findProvider(this.deps.providers, providerName).authenticate(body);
    const owner = await identitiesRepo.find(profile.provider, profile.providerUserId);
    if (owner?.user_id === userId) return this.getProfile(userId); // đã liên kết rồi
    if (owner) {
      throw new ConflictError("This account is linked to another user", ErrorCode.IDENTITY_IN_USE);
    }
    try {
      await identitiesRepo.create({
        userId,
        provider: profile.provider,
        providerUserId: profile.providerUserId,
        email: profile.email,
      });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      // Dính 1 trong 2 UNIQUE. Xem lại tài khoản này đang thuộc ai để báo đúng lỗi.
      const raced = await identitiesRepo.find(profile.provider, profile.providerUserId);
      if (raced?.user_id === userId) return this.getProfile(userId); // request song song vừa liên kết
      if (raced) {
        throw new ConflictError("This account is linked to another user", ErrorCode.IDENTITY_IN_USE);
      }
      // UNIQUE (user_id, provider): user đã liên kết 1 tài khoản khác cùng provider.
      throw new ConflictError(
        `Already linked another ${profile.provider} account`,
        ErrorCode.PROVIDER_ALREADY_LINKED,
      );
    }
    return this.getProfile(userId);
  };

  /** Không cho huỷ cách đăng nhập cuối cùng, kẻo user không vào được tài khoản nữa. */
  unlinkProvider = async (userId: string, provider: ProviderName) => {
    await withTransaction(async (tx) => {
      // FOR UPDATE: 2 request huỷ liên kết song song không cùng lọt qua được bước đếm.
      const { rows } = await tx.query<UserRow>("SELECT * FROM users WHERE id = $1 FOR UPDATE", [
        userId,
      ]);
      const user = rows[0];
      if (!user) throw new NotFoundError("User not found", ErrorCode.USER_NOT_FOUND);
      const identities = await identitiesRepo.listForUser(userId, tx);
      if (!identities.some((i) => i.provider === provider)) {
        throw new NotFoundError(`No linked ${provider} account`, ErrorCode.IDENTITY_NOT_FOUND);
      }
      if (loginMethodCount(user, identities) <= 1) {
        throw new BadRequestError(
          "Cannot remove your only sign-in method",
          ErrorCode.LAST_LOGIN_METHOD,
        );
      }
      await identitiesRepo.delete(userId, provider, tx);
    });
  };

  // ---------- SĐT ----------

  /** Gửi OTP để gắn SĐT vào tài khoản đang đăng nhập (thêm mới hoặc đổi số). */
  requestPhoneLink = async (userId: string, phone: string) => {
    const owner = await usersRepo.findByPhone(phone);
    // Kiểm tra trước khi gửi: khỏi tốn 1 tin ZNS cho SĐT chắc chắn không gắn được.
    if (owner?.id === userId)
      throw new BadRequestError("Phone already linked", ErrorCode.PHONE_ALREADY_LINKED);
    if (owner) throw new ConflictError("Phone is used by another account", ErrorCode.PHONE_IN_USE);
    return this.deps.otp.send(phone, OtpPurpose.LINK);
  };

  verifyPhoneLink = async (userId: string, phone: string, code: string) => {
    // purpose LINK: mã OTP đăng nhập không dùng để gắn SĐT được và ngược lại.
    await this.deps.otp.verify(phone, OtpPurpose.LINK, code);
    try {
      await usersRepo.setPhone(userId, phone);
    } catch (err) {
      if (isUniqueViolation(err))
        throw new ConflictError("Phone is used by another account", ErrorCode.PHONE_IN_USE);
      throw err;
    }
    return this.getProfile(userId);
  };

  removePhone = async (userId: string) => {
    await withTransaction(async (tx) => {
      const { rows } = await tx.query<UserRow>("SELECT * FROM users WHERE id = $1 FOR UPDATE", [
        userId,
      ]);
      const user = rows[0];
      if (!user) throw new NotFoundError("User not found", ErrorCode.USER_NOT_FOUND);
      if (!user.phone) throw new NotFoundError("No phone linked", ErrorCode.PHONE_NOT_FOUND);
      if (loginMethodCount(user, await identitiesRepo.listForUser(userId, tx)) <= 1) {
        throw new BadRequestError(
          "Cannot remove your only sign-in method",
          ErrorCode.LAST_LOGIN_METHOD,
        );
      }
      await usersRepo.setPhone(userId, null, tx);
    });
  };

  // ---------- Thiết bị ----------

  /** Danh sách thiết bị đang đăng nhập. `current: true` = thiết bị đang gọi API. */
  listSessions = async (userId: string, currentSessionId: string) => {
    const rows = await sessionsRepo.listActive(userId);
    return rows.map((s) => ({
      id: s.id,
      userAgent: s.user_agent,
      ip: s.ip,
      createdAt: s.created_at,
      lastUsedAt: s.last_used_at,
      current: s.id === currentSessionId,
    }));
  };

  revokeSession = async (userId: string, sessionId: string) => {
    if (!(await sessionsRepo.revoke(sessionId, userId))) {
      throw new NotFoundError("Session not found", ErrorCode.SESSION_NOT_FOUND);
    }
  };

  revokeOtherSessions = async (userId: string, currentSessionId: string) => ({
    revoked: await sessionsRepo.revokeAllForUser(userId, currentSessionId),
  });
}
```

**`src/modules/me/me.routes.ts`**

```ts
import { Router } from "express";
import { z } from "zod";
import { currentAuth, requireAuth } from "@/middleware/auth";
import { authRateLimit } from "@/middleware/rate-limit";
import { phoneOtpSchema, phoneVerifySchema } from "@/modules/auth/auth.schema";
import { ProviderName } from "@/modules/auth/providers/identity-provider";
import { changePasswordSchema, deleteAccountSchema, updateProfileSchema } from "./me.schema";
import type { MeService } from "./me.service";

const idParam = z.object({ id: z.uuid() });
const providerParam = z.object({ provider: z.enum(ProviderName) });

export const meRouter = (service: MeService, opts: { rateLimitMax: number }) => {
  const r = Router();
  r.use(requireAuth); // mọi route /me đều cần đăng nhập
  // Gửi OTP tốn tiền: 1 tài khoản đổi liên tục nhiều SĐT thì giới hạn theo SĐT không chặn được.
  const limit = authRateLimit(opts.rateLimitMax);

  r.get("/", async (req, res) => {
    res.json(await service.getProfile(currentAuth(req).userId));
  });

  r.patch("/", async (req, res) => {
    const input = updateProfileSchema.parse(req.body);
    res.json(await service.updateProfile(currentAuth(req).userId, input));
  });

  r.delete("/", async (req, res) => {
    await service.deleteAccount(currentAuth(req).userId, deleteAccountSchema.parse(req.body));
    res.status(204).end();
  });

  r.put("/password", async (req, res) => {
    const { userId, sessionId } = currentAuth(req);
    await service.changePassword(userId, sessionId, changePasswordSchema.parse(req.body));
    res.status(204).end();
  });

  // Liên kết thêm Google/Zalo vào tài khoản đang đăng nhập. Body giống route login.
  r.post("/identities/:provider", async (req, res) => {
    const userId = currentAuth(req).userId;
    res.json(await service.linkProvider(userId, String(req.params.provider), req.body));
  });

  r.delete("/identities/:provider", async (req, res) => {
    await service.unlinkProvider(currentAuth(req).userId, providerParam.parse(req.params).provider);
    res.status(204).end();
  });

  r.post("/phone/otp", limit, async (req, res) => {
    const { phone } = phoneOtpSchema.parse(req.body);
    res.json(await service.requestPhoneLink(currentAuth(req).userId, phone));
  });

  r.post("/phone/verify", limit, async (req, res) => {
    const { phone, code } = phoneVerifySchema.parse(req.body);
    res.json(await service.verifyPhoneLink(currentAuth(req).userId, phone, code));
  });

  r.delete("/phone", async (req, res) => {
    await service.removePhone(currentAuth(req).userId);
    res.status(204).end();
  });

  r.get("/sessions", async (req, res) => {
    const { userId, sessionId } = currentAuth(req);
    res.json({ items: await service.listSessions(userId, sessionId) });
  });

  // Đăng xuất mọi thiết bị KHÁC, giữ thiết bị đang dùng.
  r.delete("/sessions", async (req, res) => {
    const { userId, sessionId } = currentAuth(req);
    res.json(await service.revokeOtherSessions(userId, sessionId));
  });

  r.delete("/sessions/:id", async (req, res) => {
    await service.revokeSession(currentAuth(req).userId, idParam.parse(req.params).id);
    res.status(204).end();
  });

  return r;
};
```

**`src/app.ts`**

```ts
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env, OtpSenderKind } from "./config/env";
import { type Mailer, SmtpMailer } from "./lib/mailer";
import { errorHandler, notFoundHandler } from "./middleware/error-handler";
import { adminRouter } from "./modules/admin/admin.routes";
import { authRouter } from "./modules/auth/auth.routes";
import { AuthService } from "./modules/auth/auth.service";
import { GoogleProvider } from "./modules/auth/providers/google.provider";
import type { IdentityProvider } from "./modules/auth/providers/identity-provider";
import { healthRouter } from "./modules/health/health.routes";
import { meRouter } from "./modules/me/me.routes";
import { MeService } from "./modules/me/me.service";
import { OtpService } from "./modules/otp/otp.service";
import { ConsoleOtpSender, type OtpSender } from "./modules/otp/otp-sender";
import { ZaloOaTokenStore } from "./modules/otp/zalo-oa-token";
import { ZnsOtpSender } from "./modules/otp/zns-otp-sender";

/** Những thứ gọi ra bên ngoài hoặc cần chỉnh khi test. */
export interface AppDeps {
  mailer: Mailer;
  authRateLimitMax: number;
  providers: IdentityProvider[];
  otpSender: OtpSender;
}

/** Provider nào có cấu hình trong env thì bật. */
const defaultProviders = (): IdentityProvider[] => {
  const list: IdentityProvider[] = [];
  if (env.GOOGLE_CLIENT_IDS.length > 0) list.push(new GoogleProvider(env.GOOGLE_CLIENT_IDS));
  return list;
};

const defaultOtpSender = (): OtpSender => {
  if (env.OTP_SENDER === OtpSenderKind.CONSOLE) return new ConsoleOtpSender();
  // env.ts đã bắt buộc các biến này khi OTP_SENDER=zns.
  const tokens = new ZaloOaTokenStore({
    appId: env.ZALO_APP_ID ?? "",
    appSecret: env.ZALO_APP_SECRET ?? "",
    initialRefreshToken: env.ZALO_OA_REFRESH_TOKEN,
  });
  return new ZnsOtpSender(tokens, {
    templateId: env.ZNS_OTP_TEMPLATE_ID ?? "",
    otpParam: env.ZNS_OTP_PARAM,
  });
};

export const createApp = (overrides: Partial<AppDeps> = {}) => {
  const deps: AppDeps = {
    mailer: overrides.mailer ?? new SmtpMailer(),
    authRateLimitMax: overrides.authRateLimitMax ?? env.AUTH_RATE_LIMIT_MAX,
    providers: overrides.providers ?? defaultProviders(),
    otpSender: overrides.otpSender ?? defaultOtpSender(),
  };
  const otp = new OtpService(deps.otpSender);

  const app = express();
  app.disable("x-powered-by");
  // Đứng sau Caddy: req.ip phải lấy từ X-Forwarded-For, không thì mọi request cùng 1 IP.
  app.set("trust proxy", env.TRUST_PROXY);
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN === "*" ? true : env.CORS_ORIGIN.split(",") }));
  app.use(express.json({ limit: "10kb" }));

  app.use(healthRouter);
  app.use(
    "/api/auth",
    authRouter(new AuthService({ ...deps, otp }), { rateLimitMax: deps.authRateLimitMax }),
  );
  app.use(
    "/api/me",
    meRouter(new MeService({ ...deps, otp }), { rateLimitMax: deps.authRateLimitMax }),
  );
  app.use("/api/admin", adminRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
};
```

<details><summary><code>tests/helpers.ts</code></summary>

```ts
import request from "supertest";
import { type AppDeps, createApp } from "@/app";
import { pool } from "@/db/pool";
import { ErrorCode, UnauthorizedError } from "@/errors";
import type { Mailer, MailMessage } from "@/lib/mailer";
import {
  type ExternalProfile,
  type IdentityProvider,
  ProviderName,
} from "@/modules/auth/providers/identity-provider";
import type { OtpSender } from "@/modules/otp/otp-sender";
import { Role } from "@/modules/users/users.repo";

type App = ReturnType<typeof createApp>;

/** Mailer giả: lưu thư vào mảng thay vì gửi. */
export class FakeMailer implements Mailer {
  readonly sent: MailMessage[] = [];
  send = async (msg: MailMessage) => {
    this.sent.push(msg);
  };
  /** Lấy token trong link của thư gần nhất gửi tới `to`. */
  lastToken = (to: string): string => {
    const msg = this.sent.filter((m) => m.to === to).at(-1);
    const token = msg?.text.match(/token=([\w-]+)/)?.[1];
    if (!token) throw new Error(`no token mailed to ${to}`);
    return token;
  };
}

/**
 * Provider giả: client gửi `{ idToken: "<key>" }`, trả profile đã đăng ký sẵn cho key đó.
 * Key lạ -> 401 như token sai.
 */
export class FakeProvider implements IdentityProvider {
  readonly profiles = new Map<string, Omit<ExternalProfile, "provider">>();
  constructor(readonly name: ProviderName) {}
  authenticate = async (body: unknown): Promise<ExternalProfile> => {
    const key = (body as { idToken?: string })?.idToken ?? "";
    const p = this.profiles.get(key);
    if (!p) throw new UnauthorizedError("Invalid token", ErrorCode.INVALID_PROVIDER_TOKEN);
    return { provider: this.name, ...p };
  };
}

/** OTP sender giả: lưu mã đã "gửi". `fail = true` để giả lập ZNS lỗi. */
export class FakeOtpSender implements OtpSender {
  readonly sent: { phone: string; code: string }[] = [];
  fail = false;
  send = async (phone: string, code: string) => {
    if (this.fail) throw new Error("ZNS down");
    this.sent.push({ phone, code });
  };
  lastCode = (phone: string): string => {
    const code = this.sent.filter((m) => m.phone === phone).at(-1)?.code;
    if (!code) throw new Error(`no OTP sent to ${phone}`);
    return code;
  };
}

export const testApp = (overrides: Partial<AppDeps> = {}) => {
  const mailer = new FakeMailer();
  const google = new FakeProvider(ProviderName.GOOGLE);
  const otp = new FakeOtpSender();
  const app = createApp({ mailer, providers: [google], otpSender: otp, ...overrides });
  return { app, mailer, google, otp };
};

/** Xoá sạch dữ liệu giữa các test. CASCADE xoá luôn bảng con. */
export const resetDb = async () => {
  await pool.query("TRUNCATE users, otp_codes, zalo_oa_tokens CASCADE");
};

let seq = 0;
export const registerUser = async (app: App, overrides: Record<string, string> = {}) => {
  seq += 1;
  const body = {
    email: `user${seq}@example.com`,
    password: "secret-123",
    name: "An",
    ...overrides,
  };
  const res = await request(app).post("/api/auth/register").send(body);
  if (res.status !== 201) throw new Error(`register failed: ${JSON.stringify(res.body)}`);
  return {
    ...body,
    user: res.body.user,
    tokens: res.body.tokens,
    bearer: `Bearer ${res.body.tokens.accessToken}`,
  };
};

/** Cấp quyền admin trực tiếp trong DB rồi refresh để access token mang role mới. */
export const makeAdmin = async (app: App, u: Awaited<ReturnType<typeof registerUser>>) => {
  await pool.query("UPDATE users SET role = $2 WHERE id = $1", [u.user.id, Role.ADMIN]);
  const res = await request(app)
    .post("/api/auth/refresh")
    .send({ refreshToken: u.tokens.refreshToken });
  return `Bearer ${res.body.tokens.accessToken}`;
};
```

</details>

<details><summary><code>tests/phone.test.ts</code></summary>

```ts
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { migrate } from "@/db/migrate";
import { pool } from "@/db/pool";
import { ErrorCode } from "@/errors";
import { normalizeVnPhone } from "@/lib/phone";
import { registerUser, resetDb, testApp } from "./helpers";

const { app, otp } = testApp();
const PHONE = "84912345678";
beforeAll(() => migrate());
beforeEach(async () => {
  await resetDb();
  otp.sent.length = 0;
  otp.fail = false;
});
afterAll(() => pool.end());

const sendOtp = (phone = "0912345678") => request(app).post("/api/auth/phone/otp").send({ phone });
const verifyOtp = (code: string, phone = "0912345678") =>
  request(app).post("/api/auth/phone/verify").send({ phone, code });
/** Lùi thời gian tạo mã để bỏ qua cooldown 60 giây. */
const skipCooldown = () =>
  pool.query("UPDATE otp_codes SET created_at = created_at - interval '61 seconds'");

describe("normalizeVnPhone", () => {
  it.each([
    ["0912345678", PHONE],
    ["+84 912 345 678", PHONE],
    ["84-912-345-678", PHONE],
    ["0381234567", "84381234567"],
  ])("%s -> %s", (input, out) => expect(normalizeVnPhone(input)).toBe(out));

  it.each(["0123", "0212345678", "09123456789", "abc"])("%s -> null", (input) =>
    expect(normalizeVnPhone(input)).toBeNull(),
  );
});

describe("đăng nhập bằng SĐT", () => {
  it("gửi mã -> nhập đúng -> tạo user mới chỉ có SĐT", async () => {
    const sent = await sendOtp();
    expect(sent.status).toBe(200);
    expect(sent.body).toEqual({ expiresIn: 300, resendAfter: 60 });
    expect(otp.lastCode(PHONE)).toMatch(/^\d{6}$/);

    const res = await verifyOtp(otp.lastCode(PHONE));
    expect(res.status).toBe(200);
    expect(res.body.isNewUser).toBe(true);
    expect(res.body.user).toMatchObject({ phone: PHONE, email: null, name: "Người dùng 5678" });
  });

  it("lần sau cùng SĐT -> cùng user", async () => {
    await sendOtp();
    const first = await verifyOtp(otp.lastCode(PHONE));
    await skipCooldown();
    await sendOtp("+84912345678");
    const second = await verifyOtp(otp.lastCode(PHONE));
    expect(second.body.isNewUser).toBe(false);
    expect(second.body.user.id).toBe(first.body.user.id);
  });

  it("DB không lưu mã gốc", async () => {
    await sendOtp();
    const { rows } = await pool.query("SELECT code_hash FROM otp_codes");
    expect(rows[0].code_hash).not.toContain(otp.lastCode(PHONE));
    expect(rows[0].code_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("mã chỉ dùng 1 lần", async () => {
    await sendOtp();
    const code = otp.lastCode(PHONE);
    expect((await verifyOtp(code)).status).toBe(200);
    const again = await verifyOtp(code);
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe(ErrorCode.OTP_INVALID);
  });

  it("sai 5 lần -> mã đúng cũng bị khoá", async () => {
    await sendOtp();
    const code = otp.lastCode(PHONE);
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect((await verifyOtp(wrong)).status).toBe(400);
    expect((await verifyOtp(code)).status).toBe(400);
  });

  it("mã hết hạn -> 400", async () => {
    await sendOtp();
    await pool.query("UPDATE otp_codes SET expires_at = now() - interval '1 second'");
    expect((await verifyOtp(otp.lastCode(PHONE))).status).toBe(400);
  });

  it("gửi lại trong 60 giây -> 429 OTP_COOLDOWN; gửi lại sau đó thì mã cũ chết", async () => {
    await sendOtp();
    const oldCode = otp.lastCode(PHONE);
    const tooSoon = await sendOtp();
    expect(tooSoon.status).toBe(429);
    expect(tooSoon.body.error.code).toBe(ErrorCode.OTP_COOLDOWN);
    await skipCooldown();
    await sendOtp();
    const newCode = otp.lastCode(PHONE);
    if (oldCode !== newCode) expect((await verifyOtp(oldCode)).status).toBe(400);
    expect((await verifyOtp(newCode)).status).toBe(200);
  });

  it("quá 5 mã / giờ -> 429 OTP_LIMIT", async () => {
    for (let i = 0; i < 5; i++) {
      expect((await sendOtp()).status).toBe(200);
      await skipCooldown();
    }
    const res = await sendOtp();
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe(ErrorCode.OTP_LIMIT);
  });

  it("2 request song song cùng SĐT -> chỉ 1 cái qua, chỉ gửi 1 tin", async () => {
    const res = await Promise.all([sendOtp(), sendOtp()]);
    expect(res.map((r) => r.status).sort()).toEqual([200, 429]);
    expect(otp.sent).toHaveLength(1);
  });

  it("ZNS lỗi -> 503 OTP_SEND_FAILED, không bị tính cooldown", async () => {
    otp.fail = true;
    const res = await sendOtp();
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe(ErrorCode.OTP_SEND_FAILED);
    otp.fail = false;
    expect((await sendOtp()).status).toBe(200);
  });

  it("SĐT sai định dạng -> 422", async () => {
    expect((await sendOtp("12345")).status).toBe(422);
  });
});

describe("gắn SĐT vào tài khoản", () => {
  it("user email gắn SĐT -> đăng nhập bằng SĐT ra đúng user đó", async () => {
    const u = await registerUser(app);
    const sent = await request(app)
      .post("/api/me/phone/otp")
      .set("Authorization", u.bearer)
      .send({ phone: "0912345678" });
    expect(sent.status).toBe(200);
    const linked = await request(app)
      .post("/api/me/phone/verify")
      .set("Authorization", u.bearer)
      .send({ phone: "0912345678", code: otp.lastCode(PHONE) });
    expect(linked.body.phone).toBe(PHONE);

    await skipCooldown();
    await sendOtp();
    const login = await verifyOtp(otp.lastCode(PHONE));
    expect(login.body.user.id).toBe(u.user.id);
  });

  it("SĐT đã thuộc người khác -> 409 PHONE_IN_USE, không tốn tin nhắn", async () => {
    await sendOtp();
    await verifyOtp(otp.lastCode(PHONE));
    const u = await registerUser(app);
    const before = otp.sent.length;
    const res = await request(app)
      .post("/api/me/phone/otp")
      .set("Authorization", u.bearer)
      .send({ phone: PHONE });
    expect(res.status).toBe(409);
    expect(otp.sent.length).toBe(before);
  });

  it("mã OTP đăng nhập không dùng để gắn SĐT được", async () => {
    const u = await registerUser(app);
    await sendOtp();
    const res = await request(app)
      .post("/api/me/phone/verify")
      .set("Authorization", u.bearer)
      .send({ phone: PHONE, code: otp.lastCode(PHONE) });
    expect(res.status).toBe(400);
  });

  it("1 tài khoản đổi liên tục nhiều SĐT -> 429 TOO_MANY_REQUESTS (giới hạn theo IP)", async () => {
    const { app: limited } = testApp({ authRateLimitMax: 3 });
    const u = await registerUser(limited);
    const sendLink = (phone: string) =>
      request(limited).post("/api/me/phone/otp").set("Authorization", u.bearer).send({ phone });
    for (const phone of ["0912000001", "0912000002", "0912000003"]) {
      expect((await sendLink(phone)).status).toBe(200);
    }
    const res = await sendLink("0912000004");
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe(ErrorCode.TOO_MANY_REQUESTS);
  });

  it("gỡ SĐT: là cách duy nhất -> 400; có email+mật khẩu -> 204", async () => {
    await sendOtp();
    const phoneUser = await verifyOtp(otp.lastCode(PHONE));
    const blocked = await request(app)
      .delete("/api/me/phone")
      .set("Authorization", `Bearer ${phoneUser.body.tokens.accessToken}`);
    expect(blocked.body.error.code).toBe(ErrorCode.LAST_LOGIN_METHOD);

    const u = await registerUser(app);
    await request(app)
      .post("/api/me/phone/otp")
      .set("Authorization", u.bearer)
      .send({ phone: "0987654321" });
    await request(app)
      .post("/api/me/phone/verify")
      .set("Authorization", u.bearer)
      .send({ phone: "0987654321", code: otp.lastCode("84987654321") });
    const ok = await request(app).delete("/api/me/phone").set("Authorization", u.bearer);
    expect(ok.status).toBe(204);
  });

  it("user chỉ có SĐT: không đặt mật khẩu được (chưa có email)", async () => {
    await sendOtp();
    const res = await verifyOtp(otp.lastCode(PHONE));
    const set = await request(app)
      .put("/api/me/password")
      .set("Authorization", `Bearer ${res.body.tokens.accessToken}`)
      .send({ newPassword: "secret-123" });
    expect(set.body.error.code).toBe(ErrorCode.EMAIL_REQUIRED);
  });
});
```

</details>

<details><summary><code>tests/zns.test.ts</code></summary>

```ts
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { migrate } from "@/db/migrate";
import { pool } from "@/db/pool";
import { ZaloOaTokenStore } from "@/modules/otp/zalo-oa-token";
import { ZnsOtpSender } from "@/modules/otp/zns-otp-sender";
import { resetDb } from "./helpers";

beforeAll(() => migrate());
beforeEach(() => resetDb());
afterEach(() => vi.restoreAllMocks());
afterAll(() => pool.end());

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const config = { appId: "app-1", appSecret: "secret-1", initialRefreshToken: "rt-0" };

/** fetch giả: OA token trả rt-1, rt-2...; ZNS trả lần lượt theo `znsReplies`. */
const mockZalo = (znsReplies: number[] = [0]) => {
  let n = 0;
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    if (String(url).startsWith("https://oauth.zaloapp.com")) {
      n += 1;
      return json({ access_token: `at-${n}`, refresh_token: `rt-${n}`, expires_in: "90000" });
    }
    return json({ error: znsReplies.shift() ?? 0, message: "x" });
  });
};

describe("ZaloOaTokenStore", () => {
  it("lần đầu dùng refresh token trong env, lưu token mới vào DB", async () => {
    const fetchMock = mockZalo();
    const store = new ZaloOaTokenStore(config);
    expect(await store.getAccessToken()).toBe("at-1");

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://oauth.zaloapp.com/v4/oa/access_token");
    expect((init.headers as Record<string, string>).secret_key).toBe("secret-1");
    expect(String(init.body)).toBe("refresh_token=rt-0&app_id=app-1&grant_type=refresh_token");

    const { rows } = await pool.query("SELECT refresh_token FROM zalo_oa_tokens");
    expect(rows[0].refresh_token).toBe("rt-1");
  });

  it("còn hạn -> không gọi Zalo; 5 lời gọi cùng lúc -> refresh 1 lần", async () => {
    const fetchMock = mockZalo();
    const store = new ZaloOaTokenStore(config);
    const tokens = await Promise.all(Array.from({ length: 5 }, () => store.getAccessToken()));
    expect(new Set(tokens)).toEqual(new Set(["at-1"]));
    await store.getAccessToken();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("instance mới (restart) đọc token trong DB, không refresh lại", async () => {
    const fetchMock = mockZalo();
    await new ZaloOaTokenStore(config).getAccessToken();
    expect(await new ZaloOaTokenStore(config).getAccessToken()).toBe("at-1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sắp hết hạn -> refresh bằng refresh token MỚI NHẤT trong DB", async () => {
    const fetchMock = mockZalo();
    await new ZaloOaTokenStore(config).getAccessToken();
    await pool.query("UPDATE zalo_oa_tokens SET expires_at = now() + interval '1 minute'");
    expect(await new ZaloOaTokenStore(config).getAccessToken()).toBe("at-2");
    expect(String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body)).toContain(
      "refresh_token=rt-1",
    );
  });

  it("Zalo trả lỗi -> ném lỗi, DB giữ nguyên", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      json({ error: -14014, error_name: "Invalid refresh token" }),
    );
    await expect(new ZaloOaTokenStore(config).getAccessToken()).rejects.toThrow();
    const { rows } = await pool.query("SELECT * FROM zalo_oa_tokens");
    expect(rows).toHaveLength(0);
  });
});

describe("ZnsOtpSender", () => {
  const sender = () =>
    new ZnsOtpSender(new ZaloOaTokenStore(config), { templateId: "tpl-1", otpParam: "otp" });

  it("gửi đúng URL, header, body", async () => {
    const fetchMock = mockZalo([0]);
    await sender().send("84912345678", "123456");
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe("https://business.openapi.zalo.me/message/template");
    expect((init.headers as Record<string, string>).access_token).toBe("at-1");
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({
      phone: "84912345678",
      template_id: "tpl-1",
      template_data: { otp: "123456" },
    });
    expect(body.tracking_id).toMatch(/^[0-9a-f]{32}$/);
  });

  it("ZNS báo lỗi (vd -118 SĐT không có Zalo) -> ném lỗi", async () => {
    mockZalo([-118]);
    await expect(sender().send("84912345678", "123456")).rejects.toThrow("ZNS error -118");
  });

  it("-124 token sai -> refresh rồi gửi lại 1 lần", async () => {
    const fetchMock = mockZalo([-124, 0]);
    await sender().send("84912345678", "123456");
    const urls = fetchMock.mock.calls.map((c) => new URL(String(c[0])).host);
    expect(urls).toEqual([
      "oauth.zaloapp.com",
      "business.openapi.zalo.me",
      "oauth.zaloapp.com",
      "business.openapi.zalo.me",
    ]);
  });

  it("-124 hai lần liền -> ném lỗi (không lặp vô hạn)", async () => {
    mockZalo([-124, -124]);
    await expect(sender().send("84912345678", "123456")).rejects.toThrow("ZNS error -124");
  });
});
```

</details>

`tests/google.test.ts`: test "Google không xác minh email -> 400 EMAIL_NOT_VERIFIED" ở bước 7 đổi thành: Google không xác minh email → **tạo user mới không có email** (`email: null`), không gộp với user trùng email. Lý do: từ bước này `users.email` được phép NULL.

[← Phase 2](02-GOOGLE.md) · [Phase 4: Zalo Mini App →](04-ZALO-MINI-APP.md)
