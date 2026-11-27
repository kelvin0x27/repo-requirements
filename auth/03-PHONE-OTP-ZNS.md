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

## ZNS là gì, chuẩn bị gì

**ZNS** (Zalo Notification Service, tài liệu mới gọi là **ZBS**) gửi tin nhắn **theo mẫu đã duyệt** từ Official Account (OA) tới **SĐT có tài khoản Zalo**. Rẻ hơn SMS brandname, nhưng có giới hạn:

- SĐT **không có Zalo** thì không nhận được tin (lỗi `-118`).
- Nội dung phải theo template đã được Zalo duyệt.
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

**Token của OA (đã đối chiếu tài liệu Zalo ngày 26/11/2026):**

| | Sống | Ghi chú |
| --- | --- | --- |
| Access token | 25 giờ (`expires_in: "90000"`, là **chuỗi**) | Có token mới thì token cũ chết ngay |
| Refresh token | 3 tháng | **CHỈ DÙNG ĐƯỢC 1 LẦN.** Mỗi lần refresh nhận refresh token mới, phải lưu lại ngay |

**Hệ quả:**

- Hai nơi cùng refresh thì nơi chậm hơn dùng token đã chết và **mất luôn quyền gửi**. Phải làm lại bước 5 bằng tay.
- Server không chạy suốt 3 tháng → refresh token hết hạn → làm lại bước 5.
- `ZALO_OA_REFRESH_TOKEN` trong env **chỉ dùng 1 lần** để nạp vào DB. Lần refresh đầu xong thì giá trị trong env đã chết. **Xoá DB (hoặc xoá bảng `zalo_oa_tokens`) thì phải lấy refresh token mới**, không dùng lại giá trị cũ trong env được.

**Một số mã lỗi ZNS hay gặp:**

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

**Gửi mã:**

```
POST /auth/phone/otp { phone } → phoneSchema chuẩn hoá về 84xxxxxxxxx (sai → 422)
      │
      ▼
OtpService.send(phone, "login")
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

**Nhập mã:**

```
POST /auth/phone/verify { phone, code }
OtpService.verify(phone, "login", code):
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

**Gửi qua ZNS:**

```
ZnsOtpSender.send(phone, code)
  token = tokenStore.getAccessToken()
  POST business.openapi.zalo.me/message/template  (header access_token)
    error = -124 (TOKEN_INVALID) → tokenStore.getAccessToken(token cũ) (bắt buộc lấy token mới) → gửi lại đúng 1 lần
  cuối cùng error = 0 → xong
            error ≠ 0 → ném ZnsError(error, message) → OtpService trả 503 OTP_SEND_FAILED
```

**Giữ token OA:**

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

### 8.1. env

| Biến | Mặc định | Ghi chú |
| --- | --- | --- |
| `OTP_SECRET` | (bắt buộc, ≥ 32 ký tự) | Khoá HMAC cho mã OTP. **Khác `JWT_SECRET`**: mỗi việc một khoá, lộ khoá này không ảnh hưởng việc kia |
| `OTP_SENDER` | `console` | `console` = in mã ra log; `zns` = gửi thật |
| `ZALO_APP_ID`, `ZALO_APP_SECRET` | | App gắn với OA |
| `ZALO_OA_REFRESH_TOKEN` | | Chỉ dùng lần đầu (xem phần chuẩn bị) |
| `ZNS_OTP_TEMPLATE_ID` | | |
| `ZNS_OTP_PARAM` | `otp` | Tên tham số OTP trong template |

Thêm các biến trên (kèm comment) vào `.env.example`.

**`src/config/env.ts`:**

- Thêm vào schema: `OTP_SECRET` (chuỗi, tối thiểu 32 ký tự); `OTP_SENDER` (enum `console` / `zns`, mặc định `console`); `ZALO_APP_ID`, `ZALO_APP_SECRET`, `ZALO_OA_REFRESH_TOKEN`, `ZNS_OTP_TEMPLATE_ID` (chuỗi, không bắt buộc); `ZNS_OTP_PARAM` (mặc định `otp`).
- Tách helper cấp module `csv` (chuỗi cách nhau bằng dấu phẩy → mảng, bỏ khoảng trắng và phần tử rỗng, mặc định rỗng). `GOOGLE_CLIENT_IDS` dùng `csv` thay cho đoạn viết thẳng ở phase 2, logic không đổi.
- Thêm `superRefine` vào schema để kiểm tra chéo giữa các biến. Mỗi lỗi là 1 issue `custom` có `path` là tên biến bị sai, nên log lúc khởi động chỉ đúng biến:
  - `NODE_ENV=production` mà `OTP_SENDER=console` → lỗi ở `OTP_SENDER`, server không khởi động. Mã OTP nằm trong log thì ai đọc được log cũng đăng nhập được mọi tài khoản.
  - `OTP_SENDER=zns` thì lặp qua `ZALO_APP_ID`, `ZALO_APP_SECRET`, `ZNS_OTP_TEMPLATE_ID`: biến nào rỗng → lỗi ở biến đó. `ZALO_OA_REFRESH_TOKEN` **không** bắt buộc (DB có token rồi thì không cần).

**`src/errors.ts`:** thêm `ServiceUnavailableError` → 503, code mặc định `SERVICE_UNAVAILABLE`, cùng kiểu với các lớp lỗi khác.

### 8.2. `migrations/004_phone_otp.sql`

1. Bỏ `NOT NULL` ở `users.email`: user SĐT không có email. Cột `UNIQUE` của Postgres cho phép nhiều giá trị `NULL`.
2. Thêm cột `users.phone` (TEXT, `UNIQUE`), dạng `84xxxxxxxxx`. **Chỉ ghi khi đã xác minh**, nên không cần cột `phone_verified_at`.
3. Bảng `otp_codes`:

| Cột | Kiểu | Ghi chú |
| --- | --- | --- |
| `id` | BIGSERIAL, PK | |
| `phone` | TEXT, bắt buộc | |
| `purpose` | TEXT, bắt buộc | `CHECK` chỉ nhận `login` / `link` |
| `code_hash` | TEXT, bắt buộc | HMAC, không lưu mã gốc |
| `attempts` | INT, mặc định 0 | Số lần nhập |
| `expires_at` | TIMESTAMPTZ, bắt buộc | |
| `consumed_at` | TIMESTAMPTZ, được NULL | Đã dùng / bị huỷ (NULL = còn dùng được) |
| `created_at` | TIMESTAMPTZ, mặc định `now()` | |

   Thêm index `otp_codes_lookup` trên (`phone`, `purpose`, `created_at` giảm dần): cả `sendStats` lẫn `attempt` đều tìm theo SĐT và lấy mã mới nhất.

4. Bảng `zalo_oa_tokens`: cột `id` (INT, PK, mặc định 1, `CHECK (id = 1)`), `access_token`, `refresh_token`, `expires_at` (đều bắt buộc), `updated_at` (mặc định `now()`). `CHECK (id = 1)` đảm bảo bảng **chỉ có đúng 1 dòng**.

### 8.3. `src/lib/phone.ts`

**`normalizeVnPhone`** (export)

- **Nhận:** chuỗi SĐT người dùng gõ.
- **Trả về:** chuỗi `84xxxxxxxxx`, hoặc `null` nếu không phải số di động VN.
- **Làm thế nào:**
  1. Bỏ khoảng trắng, dấu chấm, ngoặc đơn, gạch ngang.
  2. So với mẫu: mở đầu bằng `+84`, `84` hoặc `0`, sau đó đúng 9 chữ số mà chữ số đầu là 3, 5, 7, 8 hoặc 9. Đầu số di động VN là 3, 5, 7, 8, 9; số bàn (02x) không nhận được Zalo nên bị loại.
  3. Khớp → trả `84` + 9 số đó; không khớp → `null`.

**`phoneSchema`** (export): chuỗi tối đa 20 ký tự, `transform` gọi `normalizeVnPhone`. Ra `null` thì thêm 1 issue `custom` rồi trả `z.NEVER`, để lỗi ra 422 `VALIDATION_ERROR` như mọi lỗi validate khác. Đúng thì giá trị sau parse là SĐT đã chuẩn hoá, nên route và service luôn nhận dạng `84...`.

**Vì sao chuẩn hoá?** `0912...` và `+84912...` là cùng một số. Không chuẩn hoá thì 1 người có 2 tài khoản, và rate limit theo SĐT bị lách bằng cách đổi cách viết số.

### 8.4. `src/lib/http.ts`: `fetchJson`

- **Nhận:** `url`, `schema` (zod), `init` (tuỳ chọn của `fetch`, mặc định rỗng), `timeoutMs` (mặc định 10 giây).
- **Trả về:** body JSON đã parse theo `schema`, đúng kiểu của schema.
- **Lỗi:** quá thời gian (abort), HTTP không 2xx (message có status và host), JSON sai schema (lỗi của zod).
- **Làm thế nào:**
  1. Gọi `fetch` với `init` + `signal` là `AbortSignal.timeout(timeoutMs)`.
  2. `res.ok` sai → ném `Error`.
  3. Parse JSON bằng `schema.parse` rồi trả về.
- Giống `fetchJson` của guide giá vàng, có thêm schema.

### 8.5. `src/modules/users/users.repo.ts`

- `UserRow`: `email` giờ có thể `null` (đăng ký bằng SĐT/Zalo), thêm `phone` (`null` = chưa gắn SĐT).
- `toPublicUser`: thêm field `phone` (ngay sau `emailVerified`).
- Thêm `findByPhone(phone, db = pool)`: tìm user theo SĐT, trả `UserRow` hoặc `undefined`.
- Thêm `setPhone(id, phone, db = pool)`: cập nhật `phone` (và `updated_at`). `phone = null` = gỡ SĐT. Trùng SĐT với user khác thì để lỗi `23505` bay lên cho service xử lý.
- `create(input, db)`: `input.email` được `null`, thêm `input.phone` (tuỳ chọn). Câu INSERT thêm cột `phone` (không truyền thì `NULL`).
- `list`: điều kiện tìm `q` thêm "SĐT chứa `q`" (không hạ chữ thường, SĐT chỉ có số).

### 8.6. `src/modules/otp/otp.repo.ts`

Export kiểu `OtpPurpose` (`login` | `link`) và object `otpRepo`:

| Hàm | Làm gì |
| --- | --- |
| `replace(input, db = pool)` | `input` gồm `phone`, `purpose`, `codeHash`, `ttlSeconds`. Huỷ (đặt `consumed_at`) mọi mã chưa dùng của cùng `phone` + `purpose`, rồi thêm mã mới hết hạn sau `ttlSeconds` giây. Trả `id` mã mới. `send` gọi trong transaction (truyền `tx`) |
| `delete(id)` | Xoá hẳn 1 mã (khi gửi lỗi). Chạy trên `pool` |
| `lockPhone(phone, db)` | **Mới.** `pg_advisory_xact_lock(hashtext(phone))`: khoá theo SĐT tới hết transaction. `db` **không có mặc định**, phải truyền `tx`. Gọi trên `pool` thì mỗi câu là 1 transaction riêng, khoá nhả ngay khi câu xong → vô dụng |
| `sendStats(phone, db = pool)` | Trả `{ lastAt, lastHour }`: thời điểm tạo mã gần nhất và số mã tạo trong 1 giờ qua, đếm trong 1 câu. Chưa có mã → `{ lastAt: null, lastHour: 0 }`. Tính chung cả 2 purpose, vì chi phí tin nhắn là của SĐT. Có tham số `db` để chạy trên `tx` (cùng transaction với `lockPhone`) |
| `attempt(phone, purpose, maxAttempts)` | 1 câu UPDATE: chọn mã mới nhất còn hiệu lực (chưa dùng, chưa hết hạn) của `phone` + `purpose`, tăng `attempts` **chỉ khi** `attempts < maxAttempts`, trả `{ id, code_hash, attempts }`. Không có mã hoặc hết lượt → `undefined` |
| `consume(id)` | Đặt `consumed_at` **chỉ khi** đang NULL. Trả `true` nếu đổi được 1 dòng; `false` = request khác vừa dùng mất |

**Vì sao `attempt` tăng đếm trước rồi mới so mã?** Nếu so trước rồi mới tăng, kẻ gian bắn 100 request đoán mã song song thì cả 100 đều đọc thấy `attempts = 0` và cùng được so. Tăng trong 1 câu UPDATE có điều kiện `attempts < 5` thì chỉ 5 request đầu được so, các request sau nhận "không có dòng".

**Vì sao `lockPhone` dùng advisory lock, không dùng `FOR UPDATE`?** SĐT gửi lần đầu chưa có dòng nào trong `otp_codes` để khoá. Advisory lock khoá theo **giá trị** (một con số), nên khoá được cả khi chưa có dòng. `hashtext` đổi chuỗi SĐT thành số. Dùng bản `xact` để khoá tự nhả khi COMMIT/ROLLBACK, không lo quên nhả.

### 8.7. `src/modules/otp/otp-sender.ts`

- `interface OtpSender`: 1 hàm `send(phone, code)`, trả Promise rỗng. Gửi lỗi (hết quota, SĐT không có Zalo...) thì ném lỗi.
- `class ConsoleOtpSender implements OtpSender`: `send` chỉ ghi log mức info với field `phone` và `otp`. Đặt tên field là `otp` vì logger đã redact `*.code`. Dùng cho dev; `env.ts` chặn dùng ở production (8.1).

### 8.8. `src/modules/otp/zalo-oa-token.ts`: `ZaloOaTokenStore`

**Hằng số / kiểu trong file:**

| Tên | Là gì |
| --- | --- |
| `TOKEN_URL` | Endpoint lấy token OA (`oauth.zaloapp.com/v4/oa/access_token`, như phần chuẩn bị) |
| `EARLY_REFRESH_MS` | 5 phút: refresh sớm trước khi token hết hạn |
| `TokenResponse` (zod) | 3 field `access_token`, `refresh_token` (chuỗi không rỗng), `expires_in` (số dương, **coerce** vì Zalo trả chuỗi) |
| `interface Config` | `appId`, `appSecret`, `initialRefreshToken` (tuỳ chọn, chỉ dùng khi DB chưa có token) |

- **Constructor:** nhận `config` (kiểu `Config`).
- **State (private):** `cached` (token + `expiresAt` tính bằng ms), `inflight` (Promise của lần `load` đang chạy).

**`getAccessToken(staleToken?)`**: làm theo luồng "Giữ token OA" ở trên.

- **Nhận:** `staleToken` (tuỳ chọn) là token vừa bị Zalo từ chối (`-124`). Truyền vào để bắt buộc lấy token khác, kể cả khi token đó trông như còn hạn.
- **Trả về:** access token (chuỗi).
- **Làm thế nào:**
  1. `cached` có, khác `staleToken`, và còn hạn quá `EARLY_REFRESH_MS` → trả luôn.
  2. Không thì single-flight: `inflight` chưa có thì gán bằng `load(staleToken)` (xong, dù lỗi hay không, thì xoá `inflight`). Trả `inflight`, nên mọi lời gọi đến cùng lúc nhận chung 1 Promise.

**`load(staleToken?)`** (private): toàn bộ chạy trong `withTransaction`.

1. Đọc dòng token (`id = 1`) với `FOR UPDATE` → `row` (có thể chưa có).
2. `row` có, khác `staleToken`, còn hạn quá `EARLY_REFRESH_MS` → lưu vào `cached`, trả access token đó (instance khác vừa refresh trong lúc mình chờ khoá).
3. Không thì lấy refresh token: của `row`, không có thì `config.initialRefreshToken`. Cả hai đều không có → ném `Error` (báo cần đặt `ZALO_OA_REFRESH_TOKEN`).
4. `fetchJson(TOKEN_URL, TokenResponse, ...)`: `POST`, body dạng form (`refresh_token`, `app_id`, `grant_type=refresh_token`), header `secret_key` = `config.appSecret`.
5. Zalo trả lỗi thì JSON không có `access_token` → zod ném lỗi → transaction rollback, DB giữ nguyên.
6. Tính `expiresAt` = bây giờ + `expires_in` giây. Ghi dòng `id = 1` (chưa có thì thêm, có rồi thì ghi đè), lưu **cả** access token và refresh token mới.
7. Ghi log (kèm `expiresAt`), cập nhật `cached`, trả access token mới.

**Vì sao gọi HTTP trong lúc giữ khoá DB?** Đó chính là mục đích: instance thứ 2 phải **chờ** instance 1 refresh xong và ghi token mới, rồi mới đọc. Nếu nhả khoá trước khi gọi HTTP thì cả 2 cùng refresh bằng 1 refresh token, và nơi chậm hơn làm hỏng token.

### 8.9. `src/modules/otp/zns-otp-sender.ts`: `ZnsOtpSender`

**Hằng số / kiểu trong file:**

| Tên | Là gì |
| --- | --- |
| `ZNS_URL` | Endpoint gửi tin template (`business.openapi.zalo.me/message/template`) |
| `TOKEN_INVALID` | `-124` |
| `ZnsResponse` (zod, kèm kiểu cùng tên) | `error` (số, bắt buộc), `message` (chuỗi, tuỳ chọn) |

**`ZnsError`** (export, kế thừa `Error`): giữ mã Zalo ở field `zaloCode`; message có dạng "ZNS error" + mã + message của Zalo, để log và test nhìn ra mã lỗi.

**`class ZnsOtpSender implements OtpSender`**

- **Constructor:** nhận `tokens` (`ZaloOaTokenStore`) và `config` gồm `templateId`, `otpParam`.

**`send(phone, code)`**

- **Lỗi:** `ZnsError` khi Zalo trả `error` khác 0; lỗi của `fetchJson` / `getAccessToken` thì để bay lên.
- **Làm thế nào:**
  1. Lấy token bằng `tokens.getAccessToken()`, gọi `post`.
  2. Kết quả là `TOKEN_INVALID` → lấy token mới bằng `getAccessToken(token vừa dùng)` rồi `post` lại **đúng 1 lần**.
  3. Kết quả cuối cùng `error` khác 0 → ném `ZnsError(error, message)`.

**`post(accessToken, phone, code)`** (private): `fetchJson(ZNS_URL, ZnsResponse, ...)`, `POST` JSON, header `access_token`. Body có 4 field:

- `phone`: SĐT dạng `84...`;
- `template_id`: `config.templateId`;
- `template_data`: object 1 key, tên key là `config.otpParam`, giá trị là mã;
- `tracking_id`: **bắt buộc**, tối đa 48 ký tự, không có ký tự đặc biệt → dùng `randomUUID` bỏ dấu gạch (32 ký tự hex). Mã này dùng để tra cứu với Zalo khi khiếu nại.

Zalo trả **HTTP 200 kể cả khi lỗi**, lỗi nằm ở field `error`, nên `fetchJson` không ném mà `send` phải tự kiểm tra `error`.

### 8.10. `src/modules/otp/otp.service.ts`: `OtpService`

**Hằng số:**

| Tên | Giá trị |
| --- | --- |
| `OTP_TTL_SECONDS` (export) | 300 (5 phút) |
| `OTP_RESEND_SECONDS` (export) | 60 |
| `MAX_SENDS_PER_HOUR` | 5 |
| `MAX_ATTEMPTS` | 5 |

**`hashOtp(phone, purpose, code)`** (hàm trong module, không export): HMAC-SHA256 với khoá `env.OTP_SECRET`, dữ liệu là `phone`, `purpose`, `code` nối bằng dấu `:`, trả chuỗi hex (64 ký tự).

- Gắn `phone` vào: mã của SĐT A không dùng cho SĐT B được.
- Gắn `purpose` vào: mã đăng nhập không dùng để gắn SĐT được, và ngược lại.

**Constructor:** nhận `sender` (`OtpSender`).

**`send(phone, purpose)`**: làm theo luồng "Gửi mã" ở trên.

- **Trả về:** `{ expiresIn, resendAfter }` = `OTP_TTL_SECONDS`, `OTP_RESEND_SECONDS`.
- **Lỗi:** `429 OTP_COOLDOWN`, `429 OTP_LIMIT` (`TooManyRequestsError`), `503 OTP_SEND_FAILED` (`ServiceUnavailableError`).
- **Làm thế nào:**
  1. Sinh mã **trước** (chưa cần DB): `randomInt` từ 0 tới 999999, đệm số 0 bên trái cho đủ 6 chữ số. **Không dùng `Math.random()`**, vì nó không an toàn cho mục đích bảo mật.
  2. Mở `withTransaction`, bên trong (mọi lời gọi repo đều truyền `tx`):
     1. `otpRepo.lockPhone(phone, tx)`.
     2. `otpRepo.sendStats(phone, tx)` → `lastAt`, `lastHour`.
     3. `lastAt` có và cách bây giờ chưa tới `OTP_RESEND_SECONDS` → `OTP_COOLDOWN`.
     4. `lastHour >= MAX_SENDS_PER_HOUR` → `OTP_LIMIT`.
     5. `otpRepo.replace(..., tx)` với `codeHash` = `hashOtp(phone, purpose, code)`, `ttlSeconds` = `OTP_TTL_SECONDS`. Transaction trả `id` của mã mới ra ngoài.

     Ném lỗi ở bước 3 / 4 thì rollback, không có gì thay đổi. Không lỗi thì COMMIT và khoá được nhả.
  3. **Sau** transaction mới gọi `this.sender.send(phone, code)`. Lỗi thì: `otpRepo.delete(id)` (để không tính vào cooldown, user bấm gửi lại được ngay), ghi `logger.error` kèm `err` và `phone`, ném `OTP_SEND_FAILED`.
  4. Trả `{ expiresIn, resendAfter }`.

**Vì sao phải khoá theo SĐT?** Kiểm tra (đọc `sendStats`) rồi mới tạo mã là 2 bước tách rời. Không khoá thì 2 request song song cùng SĐT đều đọc thấy "chưa có mã nào", cùng qua cooldown, cùng tạo mã và **gửi 2 tin** (tốn tiền). Bắn 20 request cùng lúc là vượt luôn giới hạn 5 mã / giờ. Có `lockPhone` thì request thứ 2 phải chờ request 1 COMMIT, rồi mới đọc `sendStats` → thấy mã vừa tạo → `OTP_COOLDOWN`.

**Vì sao gửi tin ngoài transaction?** Gọi Zalo mất tới vài giây. Gửi trong transaction thì suốt thời gian đó giữ 1 connection của pool và giữ khoá SĐT: nhiều người gửi cùng lúc là cạn pool, cả app chậm theo. Mã đã COMMIT trước khi gửi, nên gửi lỗi phải tự `delete` mã (không trông vào rollback được).

**`verify(phone, purpose, code)`**: làm theo luồng "Nhập mã" ở trên. Đúng → mã bị đánh dấu đã dùng, không trả gì.

1. `otpRepo.attempt(phone, purpose, MAX_ATTEMPTS)`. Không có dòng → lỗi.
2. `safeEqual(code_hash của dòng đó, hashOtp(phone, purpose, code))` sai → lỗi.
3. `otpRepo.consume(id)` trả `false` (2 request đúng mã cùng lúc) → lỗi.

- Mọi trường hợp sai (hết hạn, hết lượt, sai mã, đã dùng) đều ra **cùng một** lỗi `BadRequestError` code `OTP_INVALID` (400), không cho kẻ gian biết mình sai ở đâu.

### 8.11. `auth.schema.ts` + `auth.service.ts` + `auth.routes.ts`

**Schema:**

- `phoneOtpSchema`: object có `phone` (`phoneSchema`).
- `phoneVerifySchema`: `phone` (`phoneSchema`) + `code` (chuỗi đúng 6 chữ số).
- Cả hai được export, `me.routes.ts` dùng lại.

**`AuthDeps`** thêm `otp` (`OtpService`).

**Hàm mới:**

| Hàm | Làm gì |
| --- | --- |
| `requestPhoneLogin(phone)` | Chỉ gọi `this.deps.otp.send(phone, "login")` và trả kết quả |
| `loginWithPhone(phone, code, client)` | `otp.verify(phone, "login", code)` → `findOrCreateByPhone(phone)` → trả `{ user, tokens, isNewUser }` (`user` qua `toPublicUser`, `tokens` từ `startSession(user, client)`) |
| `findOrCreateByPhone(phone)` (private) | Trả `{ user, isNewUser }`. Không dùng transaction. `usersRepo.findByPhone` có → `isNewUser: false`. Không có thì `usersRepo.create` với `email` null, `phone`, không mật khẩu, tên "Người dùng" + 4 số cuối của SĐT → `isNewUser: true`. Lỗi mà `isUniqueViolation` (request khác vừa tạo) → `findByPhone` lại, có thì trả `isNewUser: false`; còn lại ném lỗi gốc |

**Sửa vì `email` giờ có thể `NULL`:**

- `findOrCreateUser` (bước 1, tìm identity, giữ nguyên):
  - Bỏ đoạn ném `400 EMAIL_NOT_VERIFIED`. Thay bằng biến `verifiedEmail`: là `p.email` khi provider báo đã xác minh, không thì `undefined`.
  - Chỉ tìm `existing` theo `verifiedEmail` (không có thì bỏ qua bước gộp). Nhánh `existing` giữ nguyên như phase 2: email chưa xác minh thì xoá mật khẩu + `markEmailVerified` + thu hồi mọi phiên, rồi `this.attachIdentity(existing.id, p, tx)` (user đã có identity cùng provider → 409 `PROVIDER_ALREADY_LINKED`, không thì tạo identity). Vẫn không gộp theo email chưa xác nhận.
  - Tạo user mới: `email` = `verifiedEmail` (không có thì `null`), `emailVerified` = có `verifiedEmail` hay không, tên lấy `p.name`, rồi phần trước `@` của `verifiedEmail`, cuối cùng là "Người dùng" (phase 2 là "User"). Email chưa xác nhận vẫn lưu ở identity (`p.email`) để hiển thị.
- `loginWithProvider` (chạy lại 1 lần khi dính `isUniqueViolation`) và `attachIdentity` giữ nguyên phase 2.
- `sendVerification`: user không có email → `return` luôn (không tạo token, không gửi thư).
- `resendVerification`: thứ tự kiểm tra: không có user → `401`; không có email → `400 NO_EMAIL`; đã xác minh → `400 EMAIL_ALREADY_VERIFIED`; cooldown → `429`.
- `forgotPassword`: thư gửi tới `email` của tham số (đã khớp `findByEmail`) thay vì `user.email`, vì kiểu của `user.email` giờ có thể `null`.

**Routes** (`auth.routes.ts`, đều có `limit` theo IP như các route login khác):

- `POST /phone/otp` → parse `phoneOtpSchema` → `service.requestPhoneLogin(phone)`, trả JSON.
- `POST /phone/verify` → parse `phoneVerifySchema` → `service.loginWithPhone(phone, code, clientInfo(req))`, trả JSON.

### 8.12. `me.service.ts` + `me.routes.ts`

**`MeDeps`** thêm `otp` (`OtpService`), giữ `providers`.

**`loginMethodCount(user, identities)`** (hàm trong module, không export): trả số cách user đang đăng nhập được = số identity + 1 nếu có **cả** mật khẩu **và** email + 1 nếu có SĐT. Mật khẩu mà không có email thì không đăng nhập được, nên không tính.

`isUniqueViolation` đã có sẵn trong `me.service.ts` từ phase 2, `verifyPhoneLink` dùng lại. `linkProvider` **giữ nguyên** phase 2 (dính UNIQUE thì tìm lại identity: của chính user → trả profile; của user khác → 409 `IDENTITY_IN_USE`; không thấy → 409 `PROVIDER_ALREADY_LINKED`; lỗi khác ném tiếp).

| Hàm | Làm gì | Lỗi |
| --- | --- | --- |
| `requestPhoneLink(userId, phone)` | `usersRepo.findByPhone(phone)` → `owner`. Kiểm tra **trước khi gửi** để khỏi tốn 1 tin ZNS: `owner` chính là user này → lỗi; `owner` là user khác → lỗi. Còn lại trả `otp.send(phone, "link")` (`{ expiresIn, resendAfter }`) | `400 PHONE_ALREADY_LINKED`, `409 PHONE_IN_USE` (+ lỗi của `otp.send`) |
| `verifyPhoneLink(userId, phone, code)` | `otp.verify(phone, "link", code)` → `usersRepo.setPhone(userId, phone)`. Dính `isUniqueViolation` (ai đó vừa lấy số) → 409; lỗi khác ném tiếp. Xong trả `this.getProfile(userId)`. Có SĐT cũ thì bị ghi đè (đổi số) | `400 OTP_INVALID`, `409 PHONE_IN_USE` |
| `removePhone(userId)` | `withTransaction`: đọc user với `FOR UPDATE`. Không có user → 404. Chưa có SĐT → 404. `loginMethodCount` (identity lấy bằng `identitiesRepo.listForUser(userId, tx)`) `<= 1` → 400. Còn lại `usersRepo.setPhone(userId, null, tx)` | `404 USER_NOT_FOUND`, `404 PHONE_NOT_FOUND`, `400 LAST_LOGIN_METHOD` |
| `changePassword` | Sau `this.getUser(userId)`, **trước** khi kiểm tra mật khẩu cũ: user **không có email** → lỗi (đăng nhập bằng mật khẩu cần email) | `400 EMAIL_REQUIRED` |
| `unlinkProvider` | Bỏ phép đếm viết tay của phase 2 (số identity + mật khẩu), thay bằng `loginMethodCount(user, identities) <= 1` → `400 LAST_LOGIN_METHOD`. Các bước khác giữ nguyên (`FOR UPDATE`, `USER_NOT_FOUND`, `IDENTITY_NOT_FOUND`) | |

**Routes** (`me.routes.ts`, nằm sau `requireAuth` như mọi route `/me`). Import `phoneOtpSchema`, `phoneVerifySchema` từ `auth.schema` và `authRateLimit` từ middleware rate limit:

- `meRouter` nhận thêm `opts` (có `rateLimitMax`), giống `authRouter`. Trong hàm tạo `limit` = `authRateLimit(opts.rateLimitMax)` (tạo trong hàm, không phải biến module: mỗi app có bộ đếm riêng, test không ảnh hưởng nhau).
- `POST /phone/otp` (có `limit`) → parse `phoneOtpSchema` → `requestPhoneLink(userId, phone)`, trả JSON.
- `POST /phone/verify` (có `limit`) → parse `phoneVerifySchema` → `verifyPhoneLink(userId, phone, code)`, trả profile.
- `DELETE /phone` (không cần `limit`) → `removePhone(userId)` → `204`.

**Vì sao `/me/phone/*` cũng cần `limit` theo IP?** Giới hạn trong `OtpService.send` là **theo SĐT**. Một tài khoản đăng nhập có thể gọi `/me/phone/otp` với hàng trăm SĐT khác nhau, mỗi số đều chưa chạm cooldown → mỗi lần là 1 tin ZNS mất tiền. Chỉ giới hạn theo IP (hoặc theo tài khoản) mới chặn được kiểu này.

### 8.13. `app.ts`

- `AppDeps` thêm `otpSender` (`OtpSender`).
- `defaultOtpSender()` (hàm trong module, giống `defaultProviders`):
  - `env.OTP_SENDER` là `console` → `ConsoleOtpSender`;
  - còn lại (`zns`) → `ZnsOtpSender`, dùng 1 `ZaloOaTokenStore` tạo từ `ZALO_APP_ID`, `ZALO_APP_SECRET`, `ZALO_OA_REFRESH_TOKEN` (làm `initialRefreshToken`), config `templateId` từ `ZNS_OTP_TEMPLATE_ID`, `otpParam` từ `ZNS_OTP_PARAM`. Các biến Zalo có kiểu "có thể undefined" nên phải đưa giá trị rỗng cho qua kiểu TS; thực tế `env.ts` đã bắt buộc chúng khi `zns`.
- `createApp`: `deps.otpSender` lấy từ `overrides` (test truyền bản giả), không có thì `defaultOtpSender()`.
- Tạo **1** `OtpService` từ `deps.otpSender` rồi truyền cho cả `AuthService` và `MeService` (thêm field `otp` vào deps của mỗi bên).
- `meRouter` giờ nhận `{ rateLimitMax: deps.authRateLimitMax }`, giống `authRouter`.

**Cạm bẫy:**

- **Không giới hạn số tin gửi.** Kẻ gian gọi `/phone/otp` liên tục thì OA hết tiền (*SMS pumping*). Cần đủ 2 lớp: cooldown + giới hạn theo giờ **cho từng SĐT** (trong `OtpService.send`, chặn spam 1 số bằng nhiều IP), và `limit` **theo IP** trên cả `/auth/phone/*` lẫn `/me/phone/*` (chặn 1 IP / 1 tài khoản xoay vòng nhiều số).
- **Kiểm tra cooldown rồi mới tạo mã mà không khoá** → 2 request song song cùng qua kiểm tra, gửi 2 tin. Phải `lockPhone` trong cùng transaction với `sendStats` và `replace`.
- **Gọi ZNS trong transaction** → giữ khoá + connection vài giây mỗi lần gửi, cạn pool khi đông người.
- **Lưu mã bằng SHA-256 thuần** → lộ DB là dò ra mã ngay (chỉ 10⁶ khả năng). Phải dùng HMAC.
- Kiểm tra số lần nhập bằng SELECT rồi mới UPDATE → đoán song song vượt giới hạn 5 lần.
- Dùng chung mã cho "login" và "link" → mã đăng nhập bị dùng để gắn SĐT vào tài khoản khác.
- **Refresh token OA bị dùng 2 lần** → mất quyền gửi ZNS, phải cấp quyền lại bằng tay. Đừng tự viết đoạn refresh ở chỗ khác, ví dụ một cron job riêng.
- **Chạy 2 môi trường (staging + prod) chung 1 OA**: mỗi môi trường có DB riêng, cùng refresh token của 1 OA → làm hỏng token của nhau. Dùng OA (hoặc app) riêng cho mỗi môi trường, hoặc staging dùng `OTP_SENDER=console`.
- `expires_in` của Zalo là **chuỗi**: khai báo là số thuần trong zod sẽ lỗi, phải dùng coerce.
- SĐT không có Zalo thì không nhận được OTP. Cần phương án dự phòng (SMS) → xem [Mở rộng sau](04-ZALO-MINI-APP.md#mo-rong).

**Test:**

- `tests/helpers.ts`:
  - `class FakeOtpSender implements OtpSender`: mảng `sent` (mỗi phần tử có `phone`, `code`); cờ `fail` (mặc định `false`); `send` ném lỗi khi `fail`, không thì thêm vào `sent`; `lastCode(phone)` trả mã gần nhất gửi tới `phone`, không có thì ném lỗi.
  - `testApp(overrides)`: tạo thêm 1 `FakeOtpSender`, truyền vào `createApp` làm `otpSender` (vẫn để `overrides` ghi đè được), trả thêm `otp` (`{ app, mailer, google, otp }`).
  - `resetDb`: truncate thêm `otp_codes` và `zalo_oa_tokens`.
- `tests/phone.test.ts` (`beforeEach`: `resetDb()`, `otp.sent.length = 0`, `otp.fail = false`; helper `sendOtp(phone = "0912345678")`, `verifyOtp(code, phone = "0912345678")`):
  - `normalizeVnPhone`:
    - đúng: `0912345678`, `+84 912 345 678`, `84-912-345-678` → `84912345678`; `0381234567` → `84381234567`;
    - sai: `0123`, `0212345678` (số bàn), `09123456789` (11 số), `abc` → `null`.
  - Gửi → `{ expiresIn: 300, resendAfter: 60 }`, mã 6 số → nhập đúng → `isNewUser`, `phone: 84912345678`, `email: null`, `name: "Người dùng 5678"`.
  - Lần sau (viết số dạng `+84...`) → cùng user. Dùng hàm `skipCooldown()` lùi `created_at` 61 giây.
  - DB lưu hash 64 ký tự hex, không chứa mã.
  - Mã dùng 2 lần → lần 2 400.
  - Sai 5 lần → mã đúng cũng 400.
  - Hết hạn → 400.
  - Gửi lại trong 60 giây → 429 `OTP_COOLDOWN`; sau 60 giây gửi lại thì mã cũ chết, mã mới dùng được.
  - 6 lần trong 1 giờ → 429 `OTP_LIMIT`.
  - 2 request gửi mã **song song** cho cùng SĐT (`Promise.all`) → status sắp xếp lại là `[200, 429]`, fake sender chỉ nhận **1** mã.
  - `fail = true` → 503 `OTP_SEND_FAILED`; tắt `fail` → gửi lại được ngay (không dính cooldown).
  - SĐT sai (`12345`) → 422.
  - Gắn SĐT:
    - user email gắn SĐT → đăng nhập bằng SĐT ra đúng user đó;
    - SĐT của người khác → 409 và **không gửi tin** (`sent.length` không đổi);
    - mã "login" không dùng để gắn được;
    - `testApp({ authRateLimitMax: 3 })`: 1 user gọi `POST /api/me/phone/otp` với 3 SĐT khác nhau → đều 200; SĐT thứ 4 → 429 `TOO_MANY_REQUESTS` (giới hạn theo IP, không phải theo SĐT).
  - Gỡ SĐT: là cách duy nhất → `LAST_LOGIN_METHOD`; có email + mật khẩu → 204.
  - User chỉ có SĐT đặt mật khẩu → `EMAIL_REQUIRED`.
- `tests/zns.test.ts` (giả `fetch` bằng `vi.spyOn`, khôi phục sau mỗi test; helper `mockZalo(znsReplies)` (mặc định `[0]`): URL `oauth.zaloapp.com` trả lần lượt cặp token `at-1`/`rt-1`, `at-2`/`rt-2`... với `expires_in` dạng chuỗi, URL khác trả `error` lấy lần lượt từ `znsReplies` (hết thì 0); `config` với `appId` `app-1`, `appSecret` `secret-1`, `initialRefreshToken` `rt-0`):
  - `ZaloOaTokenStore`:
    - Lần đầu: body đúng `refresh_token=rt-0&app_id=app-1&grant_type=refresh_token`, header `secret_key`; DB lưu refresh token **mới**.
    - 5 lời gọi cùng lúc + 1 lời gọi sau → `fetch` chỉ được gọi 1 lần.
    - Instance mới (giả lập restart) → đọc token trong DB, không refresh.
    - Token trong DB còn 1 phút → refresh bằng refresh token **mới nhất trong DB** (`rt-1`, không phải `rt-0`).
    - Zalo trả lỗi → ném lỗi, bảng vẫn rỗng.
  - `ZnsOtpSender`:
    - Đúng URL, header `access_token`, body (`tracking_id` 32 ký tự hex).
    - `-118` → ném `ZnsError` (message có mã `-118`).
    - `-124` rồi `0` → thứ tự gọi là `oauth → zns → oauth → zns`.
    - `-124` hai lần liền → ném `ZnsError` (message có mã `-124`), không lặp vô hạn.
- `tests/google.test.ts`: test "Google không xác minh email → 400 `EMAIL_NOT_VERIFIED`" của bước 7 đổi thành: Google không xác minh email → **tạo user mới** với `email: null`, không gộp với user trùng email.

**Thử bằng tay (không cần Zalo):** `OTP_SENDER=console`, chạy `pnpm dev`, gọi `POST /api/auth/phone/otp`, đọc mã trong log (field `otp`), rồi gọi `/phone/verify`.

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
MAIL_FROM="Aihay <no-reply@aihay.local>"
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
    MAIL_FROM: z.string().default("Aihay <no-reply@aihay.local>"),
    GOOGLE_CLIENT_IDS: csv,
    OTP_SECRET: z.string().min(32, "OTP_SECRET phải dài ít nhất 32 ký tự"),
    OTP_SENDER: z.enum(["console", "zns"]).default("console"),
    ZALO_APP_ID: z.string().optional(),
    ZALO_APP_SECRET: z.string().optional(),
    ZALO_OA_REFRESH_TOKEN: z.string().optional(),
    ZNS_OTP_TEMPLATE_ID: z.string().optional(),
    ZNS_OTP_PARAM: z.string().default("otp"),
  })
  .superRefine((e, ctx) => {
    if (e.NODE_ENV === "production" && e.OTP_SENDER === "console") {
      ctx.addIssue({
        code: "custom",
        path: ["OTP_SENDER"],
        message: "Production không được in OTP ra log",
      });
    }
    if (e.OTP_SENDER === "zns") {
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
export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code = "APP_ERROR",
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class BadRequestError extends AppError {
  constructor(message = "Bad request", code = "BAD_REQUEST") {
    super(400, message, code);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Authentication required", code = "UNAUTHORIZED") {
    super(401, message, code);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Forbidden", code = "FORBIDDEN") {
    super(403, message, code);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Not found", code = "NOT_FOUND") {
    super(404, message, code);
  }
}

export class ConflictError extends AppError {
  constructor(message = "Conflict", code = "CONFLICT") {
    super(409, message, code);
  }
}

export class TooManyRequestsError extends AppError {
  constructor(message = "Too many requests", code = "TOO_MANY_REQUESTS") {
    super(429, message, code);
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message = "Service unavailable", code = "SERVICE_UNAVAILABLE") {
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
export function normalizeVnPhone(input: string): string | null {
  const compact = input.replace(/[\s.()-]/g, "");
  const m = compact.match(/^(?:\+?84|0)([35789]\d{8})$/);
  return m ? `84${m[1]}` : null;
}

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
export async function fetchJson<T>(
  url: string,
  schema: z.ZodType<T>,
  init: RequestInit = {},
  timeoutMs = 10_000,
): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
  return schema.parse(await res.json());
}
```

**`src/modules/users/users.repo.ts`**

```ts
import { type Db, pool } from "@/db/pool";

export type Role = "user" | "admin";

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
export function toPublicUser(u: UserRow) {
  return {
    id: u.id,
    email: u.email,
    emailVerified: u.email_verified_at !== null,
    phone: u.phone,
    name: u.name,
    avatarUrl: u.avatar_url,
    role: u.role,
    hasPassword: u.password_hash !== null,
    createdAt: u.created_at,
  };
}
export type PublicUser = ReturnType<typeof toPublicUser>;

export const usersRepo = {
  async findById(id: string, db: Db = pool): Promise<UserRow | undefined> {
    const { rows } = await db.query<UserRow>("SELECT * FROM users WHERE id = $1", [id]);
    return rows[0];
  },

  async findByEmail(email: string, db: Db = pool): Promise<UserRow | undefined> {
    const { rows } = await db.query<UserRow>("SELECT * FROM users WHERE email = $1", [email]);
    return rows[0];
  },

  async findByPhone(phone: string, db: Db = pool): Promise<UserRow | undefined> {
    const { rows } = await db.query<UserRow>("SELECT * FROM users WHERE phone = $1", [phone]);
    return rows[0];
  },

  async create(
    input: {
      email: string | null;
      phone?: string;
      passwordHash: string | null;
      name: string;
      avatarUrl?: string;
      emailVerified?: boolean; // true khi provider đã xác minh email (Google)
    },
    db: Db = pool,
  ): Promise<UserRow> {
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
  async updateProfile(
    id: string,
    input: { name?: string; avatarUrl?: string | null },
  ): Promise<UserRow | undefined> {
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

  async updatePassword(id: string, passwordHash: string | null, db: Db = pool): Promise<void> {
    await db.query("UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1", [
      id,
      passwordHash,
    ]);
  },

  /** Gọi nhiều lần không sao: đã xác minh rồi thì giữ nguyên thời điểm cũ. */
  async markEmailVerified(id: string, db: Db = pool): Promise<void> {
    await db.query(
      "UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()), updated_at = now() WHERE id = $1",
      [id],
    );
  },

  /** null = gỡ SĐT. Trùng SĐT user khác -> lỗi UNIQUE (23505). */
  async setPhone(id: string, phone: string | null, db: Db = pool): Promise<void> {
    await db.query("UPDATE users SET phone = $2, updated_at = now() WHERE id = $1", [id, phone]);
  },

  async setRole(id: string, role: Role): Promise<UserRow | undefined> {
    const { rows } = await pool.query<UserRow>(
      "UPDATE users SET role = $2, updated_at = now() WHERE id = $1 RETURNING *",
      [id, role],
    );
    return rows[0];
  },

  /** Phân trang + tìm theo email/tên. Dùng strpos thay LIKE để khỏi phải escape % và _. */
  async list(input: { limit: number; offset: number; q?: string }) {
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
  async delete(id: string): Promise<void> {
    await pool.query("DELETE FROM users WHERE id = $1", [id]);
  },
};
```

**`src/modules/otp/otp.repo.ts`**

```ts
import { type Db, pool } from "@/db/pool";

export type OtpPurpose = "login" | "link";

export const otpRepo = {
  /** Huỷ mã cũ còn hiệu lực rồi tạo mã mới. Trả id mã mới. */
  async replace(
    input: { phone: string; purpose: OtpPurpose; codeHash: string; ttlSeconds: number },
    db: Db = pool,
  ): Promise<string> {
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

  async delete(id: string): Promise<void> {
    await pool.query("DELETE FROM otp_codes WHERE id = $1", [id]);
  },

  /**
   * Khoá theo SĐT tới hết transaction (phải truyền `tx`). Request gửi mã khác cho cùng SĐT
   * phải chờ, nên không có 2 request cùng lọt qua bước kiểm tra cooldown / giới hạn giờ.
   */
  async lockPhone(phone: string, db: Db): Promise<void> {
    await db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [phone]);
  },

  /** Mã gần nhất + số mã đã gửi trong 1 giờ qua (cho cả 2 mục đích: tính chung chi phí SMS). */
  async sendStats(
    phone: string,
    db: Db = pool,
  ): Promise<{ lastAt: Date | null; lastHour: number }> {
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
  async attempt(
    phone: string,
    purpose: OtpPurpose,
    maxAttempts: number,
  ): Promise<{ id: string; code_hash: string; attempts: number } | undefined> {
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
  async consume(id: string): Promise<boolean> {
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
  send(phone: string, code: string): Promise<void>;
}

/** Dev: in mã ra log thay vì gửi thật. env.ts chặn dùng cái này ở production. */
export class ConsoleOtpSender implements OtpSender {
  async send(phone: string, code: string): Promise<void> {
    logger.info({ phone, otp: code }, "OTP (console sender, not really sent)");
  }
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
  async getAccessToken(staleToken?: string): Promise<string> {
    const c = this.cached;
    if (c && c.token !== staleToken && c.expiresAt - EARLY_REFRESH_MS > Date.now()) return c.token;
    this.inflight ??= this.load(staleToken).finally(() => {
      this.inflight = undefined;
    });
    return this.inflight;
  }

  private load(staleToken?: string): Promise<string> {
    return withTransaction(async (tx) => {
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

  async send(phone: string, code: string): Promise<void> {
    const token = await this.tokens.getAccessToken();
    let res = await this.post(token, phone, code);
    if (res.error === TOKEN_INVALID) {
      // Token bị thu hồi / hết hạn sớm: lấy token mới rồi thử lại đúng 1 lần.
      res = await this.post(await this.tokens.getAccessToken(token), phone, code);
    }
    if (res.error !== 0) throw new ZnsError(res.error, res.message);
  }

  private post(accessToken: string, phone: string, code: string): Promise<ZnsResponse> {
    return fetchJson(ZNS_URL, ZnsResponse, {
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
}
```

**`src/modules/otp/otp.service.ts`**

```ts
import { createHmac, randomInt } from "node:crypto";
import { env } from "@/config/env";
import { logger } from "@/config/logger";
import { withTransaction } from "@/db/pool";
import { BadRequestError, ServiceUnavailableError, TooManyRequestsError } from "@/errors";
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
function hashOtp(phone: string, purpose: OtpPurpose, code: string): string {
  return createHmac("sha256", env.OTP_SECRET).update(`${phone}:${purpose}:${code}`).digest("hex");
}

export class OtpService {
  constructor(private readonly sender: OtpSender) {}

  async send(phone: string, purpose: OtpPurpose) {
    const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
    const id = await withTransaction(async (tx) => {
      // Kiểm tra rồi mới tạo mã: phải khoá SĐT, không thì 2 request song song cùng qua kiểm tra.
      await otpRepo.lockPhone(phone, tx);
      // Mỗi tin ZNS/SMS tốn tiền -> giới hạn theo SĐT (rate limit theo IP ở route là chưa đủ).
      const { lastAt, lastHour } = await otpRepo.sendStats(phone, tx);
      if (lastAt && Date.now() - lastAt.getTime() < OTP_RESEND_SECONDS * 1000) {
        throw new TooManyRequestsError("Please wait before requesting a new code", "OTP_COOLDOWN");
      }
      if (lastHour >= MAX_SENDS_PER_HOUR) {
        throw new TooManyRequestsError("Too many codes requested, try again later", "OTP_LIMIT");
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
      throw new ServiceUnavailableError("Could not send verification code", "OTP_SEND_FAILED");
    }
    return { expiresIn: OTP_TTL_SECONDS, resendAfter: OTP_RESEND_SECONDS };
  }

  /** Đúng -> mã bị đánh dấu đã dùng. Sai / hết hạn / hết lượt -> 400 OTP_INVALID. */
  async verify(phone: string, purpose: OtpPurpose, code: string): Promise<void> {
    const row = await otpRepo.attempt(phone, purpose, MAX_ATTEMPTS);
    const invalid = new BadRequestError("Invalid or expired code", "OTP_INVALID");
    if (!row) throw invalid;
    if (!safeEqual(row.code_hash, hashOtp(phone, purpose, code))) throw invalid;
    // 2 request đúng mã cùng lúc: chỉ 1 cái consume được.
    if (!(await otpRepo.consume(row.id))) throw invalid;
  }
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
import { BadRequestError, ConflictError, TooManyRequestsError, UnauthorizedError } from "@/errors";
import { randomToken, sha256 } from "@/lib/crypto";
import type { Mailer, MailMessage } from "@/lib/mailer";
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword } from "@/lib/password";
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
import { userTokensRepo } from "./user-tokens.repo";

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

  async register(input: RegisterInput, client: ClientInfo) {
    const passwordHash = await hashPassword(input.password);
    let user: UserRow;
    try {
      user = await usersRepo.create({ email: input.email, passwordHash, name: input.name });
    } catch (err) {
      // Dựa vào UNIQUE của DB (an toàn khi 2 request đăng ký cùng lúc), không check-rồi-insert.
      if (isUniqueViolation(err))
        throw new ConflictError("Email already registered", "EMAIL_TAKEN");
      throw err;
    }
    await this.sendVerification(user);
    return { user: toPublicUser(user), tokens: await startSession(user, client) };
  }

  async login(input: LoginInput, client: ClientInfo) {
    const user = await usersRepo.findByEmail(input.email);
    // Không có user / user chưa đặt mật khẩu vẫn băm 1 lần -> thời gian trả lời như sai mật khẩu.
    const ok = await verifyPassword(
      input.password,
      user?.password_hash ?? (await DUMMY_PASSWORD_HASH),
    );
    // Cùng 1 lỗi cho mọi trường hợp: không cho biết email nào đã đăng ký.
    if (!user?.password_hash || !ok) {
      throw new UnauthorizedError("Invalid email or password", "INVALID_CREDENTIALS");
    }
    return { user: toPublicUser(user), tokens: await startSession(user, client) };
  }

  // ---------- Đăng nhập bằng provider bên ngoài (Google, Zalo...) ----------

  async loginWithProvider(providerName: string, body: unknown, client: ClientInfo) {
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
  }

  /**
   * 1. Đã liên kết -> trả user đó.
   * 2. Email (đã được provider xác minh) trùng user có sẵn -> liên kết vào user đó.
   * 3. Không thì tạo user mới.
   */
  private async findOrCreateUser(
    p: ExternalProfile,
    tx: Db,
  ): Promise<{ user: UserRow; isNewUser: boolean }> {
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
  }

  /**
   * Gắn tài khoản provider vào user CÓ SẴN (gộp theo email / SĐT).
   * User đó đã liên kết 1 tài khoản KHÁC cùng provider -> 409, không để UNIQUE (user_id, provider)
   * nổ thành 500. Ném lỗi trong transaction nên mọi thay đổi trước đó đều bị rollback.
   */
  private async attachIdentity(userId: string, p: ExternalProfile, tx: Db) {
    const linked = await identitiesRepo.listForUser(userId, tx);
    if (linked.some((i) => i.provider === p.provider)) {
      throw new ConflictError(
        `Already linked another ${p.provider} account`,
        "PROVIDER_ALREADY_LINKED",
      );
    }
    await identitiesRepo.create(
      { userId, provider: p.provider, providerUserId: p.providerUserId, email: p.email },
      tx,
    );
  }

  // ---------- Đăng nhập bằng SĐT + OTP ----------

  async requestPhoneLogin(phone: string) {
    return this.deps.otp.send(phone, "login");
  }

  /** Mã đúng -> đăng nhập; SĐT chưa có tài khoản thì tạo mới (đăng ký và đăng nhập là 1 bước). */
  async loginWithPhone(phone: string, code: string, client: ClientInfo) {
    await this.deps.otp.verify(phone, "login", code);
    const { user, isNewUser } = await this.findOrCreateByPhone(phone);
    return { user: toPublicUser(user), tokens: await startSession(user, client), isNewUser };
  }

  private async findOrCreateByPhone(phone: string): Promise<{ user: UserRow; isNewUser: boolean }> {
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
  }

  // ---------- Xác minh email ----------

  async verifyEmail(token: string) {
    const userId = await userTokensRepo.consume(sha256(token), "verify_email");
    if (!userId) throw new BadRequestError("Invalid or expired link", "INVALID_TOKEN");
    await usersRepo.markEmailVerified(userId);
  }

  async resendVerification(userId: string) {
    const user = await usersRepo.findById(userId);
    if (!user) throw new UnauthorizedError();
    if (!user.email) throw new BadRequestError("Account has no email", "NO_EMAIL");
    if (user.email_verified_at) {
      throw new BadRequestError("Email already verified", "EMAIL_ALREADY_VERIFIED");
    }
    const last = await userTokensRepo.lastCreatedAt(userId, "verify_email");
    if (last && Date.now() - last.getTime() < RESEND_COOLDOWN_MS) {
      throw new TooManyRequestsError("Please wait before requesting another email");
    }
    await this.sendVerification(user);
  }

  private async sendVerification(user: UserRow) {
    if (!user.email) return;
    const email = user.email;
    const token = randomToken();
    await withTransaction(async (tx) => {
      await userTokensRepo.invalidateAll(user.id, "verify_email", tx); // link cũ hết hiệu lực
      await userTokensRepo.create(
        {
          userId: user.id,
          purpose: "verify_email",
          tokenHash: sha256(token),
          ttlMinutes: VERIFY_TTL_MINUTES,
        },
        tx,
      );
    });
    this.sendInBackground(verifyEmailMessage(email, user.name, token));
  }

  // ---------- Quên / đặt lại mật khẩu ----------

  /** Luôn "thành công" dù email có tồn tại hay không: không cho dò email đã đăng ký. */
  async forgotPassword(email: string) {
    const user = await usersRepo.findByEmail(email);
    if (!user) return;
    const token = randomToken();
    await withTransaction(async (tx) => {
      await userTokensRepo.invalidateAll(user.id, "reset_password", tx);
      await userTokensRepo.create(
        {
          userId: user.id,
          purpose: "reset_password",
          tokenHash: sha256(token),
          ttlMinutes: RESET_TTL_MINUTES,
        },
        tx,
      );
    });
    this.sendInBackground(resetPasswordMessage(email, user.name, token));
  }

  async resetPassword(input: ResetPasswordInput) {
    const hash = await hashPassword(input.newPassword);
    await withTransaction(async (tx) => {
      const userId = await userTokensRepo.consume(sha256(input.token), "reset_password", tx);
      if (!userId) throw new BadRequestError("Invalid or expired link", "INVALID_TOKEN");
      await usersRepo.updatePassword(userId, hash, tx);
      // Mở được link trong hộp thư = chứng minh sở hữu email.
      await usersRepo.markEmailVerified(userId, tx);
      // Có thể kẻ gian đang đăng nhập bằng mật khẩu cũ -> đá ra hết.
      await sessionsRepo.revokeAllForUser(userId, undefined, tx);
    });
  }

  /**
   * Không await việc gửi mail:
   * - SMTP chậm không làm chậm API;
   * - forgot-password trả lời nhanh như nhau dù email có tồn tại hay không.
   */
  private sendInBackground(msg: MailMessage) {
    this.deps.mailer
      .send(msg)
      .catch((err) => logger.error({ err, to: msg.to }, "Send mail failed"));
  }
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

export function authRouter(service: AuthService, opts: { rateLimitMax: number }) {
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
}
```

**`src/modules/me/me.service.ts`**

```ts
import { withTransaction } from "@/db/pool";
import { BadRequestError, ConflictError, NotFoundError, UnauthorizedError } from "@/errors";
import { hashPassword, verifyPassword } from "@/lib/password";
import type { IdentityRow } from "@/modules/auth/identities.repo";
import { identitiesRepo } from "@/modules/auth/identities.repo";
import {
  findProvider,
  type IdentityProvider,
  type ProviderName,
} from "@/modules/auth/providers/identity-provider";
import { sessionsRepo } from "@/modules/auth/sessions.repo";
import type { OtpService } from "@/modules/otp/otp.service";
import { toPublicUser, type UserRow, usersRepo } from "@/modules/users/users.repo";
import type { ChangePasswordInput, DeleteAccountInput, UpdateProfileInput } from "./me.schema";

export interface MeDeps {
  providers: IdentityProvider[];
  otp: OtpService;
}

const isUniqueViolation = (err: unknown) => (err as { code?: string }).code === "23505";

/** Số cách user đang đăng nhập được. Mật khẩu mà không có email thì không dùng được. */
function loginMethodCount(user: UserRow, identities: IdentityRow[]): number {
  return identities.length + (user.password_hash && user.email ? 1 : 0) + (user.phone ? 1 : 0);
}

export class MeService {
  constructor(private readonly deps: MeDeps) {}

  private async getUser(userId: string): Promise<UserRow> {
    const user = await usersRepo.findById(userId);
    // Token còn hạn nhưng user đã bị xoá.
    if (!user) throw new NotFoundError("User not found", "USER_NOT_FOUND");
    return user;
  }

  /** Profile + các cách đăng nhập đã liên kết (để màn "Tài khoản" hiện nút Liên kết/Huỷ). */
  async getProfile(userId: string) {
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
  }

  async updateProfile(userId: string, input: UpdateProfileInput) {
    const user = await usersRepo.updateProfile(userId, input);
    if (!user) throw new NotFoundError("User not found", "USER_NOT_FOUND");
    return toPublicUser(user);
  }

  /**
   * Có mật khẩu: bắt nhập đúng mật khẩu cũ. Chưa có (user Google): đặt mật khẩu lần đầu.
   * Xong thì đăng xuất mọi thiết bị khác (phòng trường hợp mật khẩu cũ đã lộ).
   */
  async changePassword(userId: string, currentSessionId: string, input: ChangePasswordInput) {
    const user = await this.getUser(userId);
    // Đăng nhập bằng mật khẩu cần email -> user chỉ có SĐT/Zalo đặt mật khẩu cũng vô dụng.
    if (!user.email) {
      throw new BadRequestError("Add an email before setting a password", "EMAIL_REQUIRED");
    }
    if (user.password_hash) {
      const ok =
        input.currentPassword && (await verifyPassword(input.currentPassword, user.password_hash));
      if (!ok) throw new UnauthorizedError("Current password is incorrect", "WRONG_PASSWORD");
    }
    const hash = await hashPassword(input.newPassword);
    await withTransaction(async (tx) => {
      await usersRepo.updatePassword(userId, hash, tx);
      await sessionsRepo.revokeAllForUser(userId, currentSessionId, tx);
    });
  }

  /** Xoá tài khoản. Có mật khẩu thì bắt nhập lại: ai cầm được access token cũng không xoá được. */
  async deleteAccount(userId: string, input: DeleteAccountInput) {
    const user = await this.getUser(userId);
    if (user.password_hash) {
      const ok = input.password && (await verifyPassword(input.password, user.password_hash));
      if (!ok) throw new UnauthorizedError("Password is incorrect", "WRONG_PASSWORD");
    }
    await usersRepo.delete(userId);
  }

  // ---------- Liên kết Google/Zalo khi đang đăng nhập ----------

  async linkProvider(userId: string, providerName: string, body: unknown) {
    const profile = await findProvider(this.deps.providers, providerName).authenticate(body);
    const owner = await identitiesRepo.find(profile.provider, profile.providerUserId);
    if (owner?.user_id === userId) return this.getProfile(userId); // đã liên kết rồi
    if (owner) {
      throw new ConflictError("This account is linked to another user", "IDENTITY_IN_USE");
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
        throw new ConflictError("This account is linked to another user", "IDENTITY_IN_USE");
      }
      // UNIQUE (user_id, provider): user đã liên kết 1 tài khoản khác cùng provider.
      throw new ConflictError(
        `Already linked another ${profile.provider} account`,
        "PROVIDER_ALREADY_LINKED",
      );
    }
    return this.getProfile(userId);
  }

  /** Không cho huỷ cách đăng nhập cuối cùng, kẻo user không vào được tài khoản nữa. */
  async unlinkProvider(userId: string, provider: ProviderName) {
    await withTransaction(async (tx) => {
      // FOR UPDATE: 2 request huỷ liên kết song song không cùng lọt qua được bước đếm.
      const { rows } = await tx.query<UserRow>("SELECT * FROM users WHERE id = $1 FOR UPDATE", [
        userId,
      ]);
      const user = rows[0];
      if (!user) throw new NotFoundError("User not found", "USER_NOT_FOUND");
      const identities = await identitiesRepo.listForUser(userId, tx);
      if (!identities.some((i) => i.provider === provider)) {
        throw new NotFoundError(`No linked ${provider} account`, "IDENTITY_NOT_FOUND");
      }
      if (loginMethodCount(user, identities) <= 1) {
        throw new BadRequestError("Cannot remove your only sign-in method", "LAST_LOGIN_METHOD");
      }
      await identitiesRepo.delete(userId, provider, tx);
    });
  }

  // ---------- SĐT ----------

  /** Gửi OTP để gắn SĐT vào tài khoản đang đăng nhập (thêm mới hoặc đổi số). */
  async requestPhoneLink(userId: string, phone: string) {
    const owner = await usersRepo.findByPhone(phone);
    // Kiểm tra trước khi gửi: khỏi tốn 1 tin ZNS cho SĐT chắc chắn không gắn được.
    if (owner?.id === userId)
      throw new BadRequestError("Phone already linked", "PHONE_ALREADY_LINKED");
    if (owner) throw new ConflictError("Phone is used by another account", "PHONE_IN_USE");
    return this.deps.otp.send(phone, "link");
  }

  async verifyPhoneLink(userId: string, phone: string, code: string) {
    // purpose "link": mã OTP đăng nhập không dùng để gắn SĐT được và ngược lại.
    await this.deps.otp.verify(phone, "link", code);
    try {
      await usersRepo.setPhone(userId, phone);
    } catch (err) {
      if (isUniqueViolation(err))
        throw new ConflictError("Phone is used by another account", "PHONE_IN_USE");
      throw err;
    }
    return this.getProfile(userId);
  }

  async removePhone(userId: string) {
    await withTransaction(async (tx) => {
      const { rows } = await tx.query<UserRow>("SELECT * FROM users WHERE id = $1 FOR UPDATE", [
        userId,
      ]);
      const user = rows[0];
      if (!user) throw new NotFoundError("User not found", "USER_NOT_FOUND");
      if (!user.phone) throw new NotFoundError("No phone linked", "PHONE_NOT_FOUND");
      if (loginMethodCount(user, await identitiesRepo.listForUser(userId, tx)) <= 1) {
        throw new BadRequestError("Cannot remove your only sign-in method", "LAST_LOGIN_METHOD");
      }
      await usersRepo.setPhone(userId, null, tx);
    });
  }

  // ---------- Thiết bị ----------

  /** Danh sách thiết bị đang đăng nhập. `current: true` = thiết bị đang gọi API. */
  async listSessions(userId: string, currentSessionId: string) {
    const rows = await sessionsRepo.listActive(userId);
    return rows.map((s) => ({
      id: s.id,
      userAgent: s.user_agent,
      ip: s.ip,
      createdAt: s.created_at,
      lastUsedAt: s.last_used_at,
      current: s.id === currentSessionId,
    }));
  }

  async revokeSession(userId: string, sessionId: string) {
    if (!(await sessionsRepo.revoke(sessionId, userId))) {
      throw new NotFoundError("Session not found", "SESSION_NOT_FOUND");
    }
  }

  async revokeOtherSessions(userId: string, currentSessionId: string) {
    return { revoked: await sessionsRepo.revokeAllForUser(userId, currentSessionId) };
  }
}
```

**`src/modules/me/me.routes.ts`**

```ts
import { Router } from "express";
import { z } from "zod";
import { currentAuth, requireAuth } from "@/middleware/auth";
import { authRateLimit } from "@/middleware/rate-limit";
import { phoneOtpSchema, phoneVerifySchema } from "@/modules/auth/auth.schema";
import { changePasswordSchema, deleteAccountSchema, updateProfileSchema } from "./me.schema";
import type { MeService } from "./me.service";

const idParam = z.object({ id: z.uuid() });
const providerParam = z.object({ provider: z.enum(["google", "zalo"]) });

export function meRouter(service: MeService, opts: { rateLimitMax: number }) {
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
}
```

**`src/app.ts`**

```ts
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env";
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
function defaultProviders(): IdentityProvider[] {
  const list: IdentityProvider[] = [];
  if (env.GOOGLE_CLIENT_IDS.length > 0) list.push(new GoogleProvider(env.GOOGLE_CLIENT_IDS));
  return list;
}

function defaultOtpSender(): OtpSender {
  if (env.OTP_SENDER === "console") return new ConsoleOtpSender();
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
}

export function createApp(overrides: Partial<AppDeps> = {}) {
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
}
```

<details><summary><code>tests/helpers.ts</code></summary>

```ts
import request from "supertest";
import { type AppDeps, createApp } from "@/app";
import { pool } from "@/db/pool";
import { UnauthorizedError } from "@/errors";
import type { Mailer, MailMessage } from "@/lib/mailer";
import type {
  ExternalProfile,
  IdentityProvider,
  ProviderName,
} from "@/modules/auth/providers/identity-provider";
import type { OtpSender } from "@/modules/otp/otp-sender";

type App = ReturnType<typeof createApp>;

/** Mailer giả: lưu thư vào mảng thay vì gửi. */
export class FakeMailer implements Mailer {
  readonly sent: MailMessage[] = [];
  async send(msg: MailMessage) {
    this.sent.push(msg);
  }
  /** Lấy token trong link của thư gần nhất gửi tới `to`. */
  lastToken(to: string): string {
    const msg = this.sent.filter((m) => m.to === to).at(-1);
    const token = msg?.text.match(/token=([\w-]+)/)?.[1];
    if (!token) throw new Error(`no token mailed to ${to}`);
    return token;
  }
}

/**
 * Provider giả: client gửi `{ idToken: "<key>" }`, trả profile đã đăng ký sẵn cho key đó.
 * Key lạ -> 401 như token sai.
 */
export class FakeProvider implements IdentityProvider {
  readonly profiles = new Map<string, Omit<ExternalProfile, "provider">>();
  constructor(readonly name: ProviderName) {}
  async authenticate(body: unknown): Promise<ExternalProfile> {
    const key = (body as { idToken?: string })?.idToken ?? "";
    const p = this.profiles.get(key);
    if (!p) throw new UnauthorizedError("Invalid token", "INVALID_PROVIDER_TOKEN");
    return { provider: this.name, ...p };
  }
}

/** OTP sender giả: lưu mã đã "gửi". `fail = true` để giả lập ZNS lỗi. */
export class FakeOtpSender implements OtpSender {
  readonly sent: { phone: string; code: string }[] = [];
  fail = false;
  async send(phone: string, code: string) {
    if (this.fail) throw new Error("ZNS down");
    this.sent.push({ phone, code });
  }
  lastCode(phone: string): string {
    const code = this.sent.filter((m) => m.phone === phone).at(-1)?.code;
    if (!code) throw new Error(`no OTP sent to ${phone}`);
    return code;
  }
}

export function testApp(overrides: Partial<AppDeps> = {}) {
  const mailer = new FakeMailer();
  const google = new FakeProvider("google");
  const otp = new FakeOtpSender();
  const app = createApp({ mailer, providers: [google], otpSender: otp, ...overrides });
  return { app, mailer, google, otp };
}

/** Xoá sạch dữ liệu giữa các test. CASCADE xoá luôn bảng con. */
export async function resetDb() {
  await pool.query("TRUNCATE users, otp_codes, zalo_oa_tokens CASCADE");
}

let seq = 0;
export async function registerUser(app: App, overrides: Record<string, string> = {}) {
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
}

/** Cấp quyền admin trực tiếp trong DB rồi refresh để access token mang role mới. */
export async function makeAdmin(app: App, u: Awaited<ReturnType<typeof registerUser>>) {
  await pool.query("UPDATE users SET role = 'admin' WHERE id = $1", [u.user.id]);
  const res = await request(app)
    .post("/api/auth/refresh")
    .send({ refreshToken: u.tokens.refreshToken });
  return `Bearer ${res.body.tokens.accessToken}`;
}
```

</details>

<details><summary><code>tests/phone.test.ts</code></summary>

```ts
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { migrate } from "@/db/migrate";
import { pool } from "@/db/pool";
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
    expect(again.body.error.code).toBe("OTP_INVALID");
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
    expect(tooSoon.body.error.code).toBe("OTP_COOLDOWN");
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
    expect(res.body.error.code).toBe("OTP_LIMIT");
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
    expect(res.body.error.code).toBe("OTP_SEND_FAILED");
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
    expect(res.body.error.code).toBe("TOO_MANY_REQUESTS");
  });

  it("gỡ SĐT: là cách duy nhất -> 400; có email+mật khẩu -> 204", async () => {
    await sendOtp();
    const phoneUser = await verifyOtp(otp.lastCode(PHONE));
    const blocked = await request(app)
      .delete("/api/me/phone")
      .set("Authorization", `Bearer ${phoneUser.body.tokens.accessToken}`);
    expect(blocked.body.error.code).toBe("LAST_LOGIN_METHOD");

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
    expect(set.body.error.code).toBe("EMAIL_REQUIRED");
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
function mockZalo(znsReplies: number[] = [0]) {
  let n = 0;
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    if (String(url).startsWith("https://oauth.zaloapp.com")) {
      n += 1;
      return json({ access_token: `at-${n}`, refresh_token: `rt-${n}`, expires_in: "90000" });
    }
    return json({ error: znsReplies.shift() ?? 0, message: "x" });
  });
}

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
