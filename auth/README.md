# Auth Server — Hướng dẫn build từng bước

Server xác thực cho mini-app. Có 4 cách đăng nhập: **email + mật khẩu**, **Google**, **SĐT + OTP (gửi qua Zalo ZNS)**, **Zalo Mini App**. Mọi cách đăng nhập đều dẫn về **một user duy nhất**: cùng một người đăng nhập bằng Google hay SĐT thì vẫn ra đúng tài khoản đó.

Stack giống `gold-price` và `mini-app-server`: TypeScript + Express 5 + Zod + Postgres + Vitest + Biome + pnpm.

Code đáp án **đã chạy thật**: mỗi bước đều qua `pnpm check`, `pnpm typecheck`, `pnpm test` (bước cuối có 107 test, chạy trên Postgres thật). Đã chạy server thật và thử 2 luồng: đăng ký → nhận email qua Mailpit → xác minh; gửi OTP → nhập mã → đăng nhập.
Google, Zalo và ZNS **chỉ được test bằng mock** vì chưa có credentials thật. URL, header và body gọi Zalo lấy từ tài liệu chính thức (docs.zaloplatforms.com, xem ngày 26/11/2026). Khi có credentials, cần chạy thử bằng tài khoản thật 1 lần.

Phiên bản đã thử: Node 22.14, pnpm 12.16, TypeScript 7.0, Vitest 5.1, Postgres 17.

## Các file

| File | Phase | Bước | Nội dung |
| --- | --- | --- | --- |
| [01-SETUP-EMAIL-PASSWORD.md](01-SETUP-EMAIL-PASSWORD.md) | 1 | 0–6 | Setup project, khung server, đăng ký/đăng nhập, access + refresh token, thiết bị, profile, xác minh email, quên mật khẩu, phân quyền, rate limit |
| [02-GOOGLE.md](02-GOOGLE.md) | 2 | 7 | Đăng nhập Google, gộp tài khoản theo email, liên kết/huỷ liên kết |
| [03-PHONE-OTP-ZNS.md](03-PHONE-OTP-ZNS.md) | 3 | 8 | Đăng nhập SĐT + OTP, gửi OTP qua Zalo ZNS, tự refresh token OA |
| [04-ZALO-MINI-APP.md](04-ZALO-MINI-APP.md) | 4 | 9 | Đăng nhập trong Zalo Mini App, lấy SĐT từ Zalo. Cách thêm kiểu đăng nhập mới. Mở rộng sau |

**Làm theo thứ tự.** Phase 1 dựng toàn bộ phần lõi: user, phiên, token, profile. Các phase sau chỉ **cắm thêm** một cách đăng nhập vào phần lõi đó.

Mỗi file chia 2 phần:

- **Phần 1: Hướng dẫn tự làm.** Mô tả từng file, từng hàm (nhận gì, trả gì, lỗi khi nào, làm thế nào), kèm cạm bẫy và test cần viết. Phần này không có code đáp án.
- **Phần 2: Code đáp án.** Code đầy đủ của từng bước.

## Cách dùng

1. Đọc Phần 1 của bước N, tự code và tự viết test.
2. Chạy `pnpm check && pnpm typecheck && pnpm test`. Đỏ thì sửa.
3. Mở Phần 2 của bước N để so sánh, commit, rồi sang bước N+1.

## Kết quả cuối cùng

Mọi route trả lỗi theo cùng một dạng: `{ error: { code, message, details? } }`.

| Method + Path | Cần đăng nhập | Phase | Làm gì |
| --- | --- | --- | --- |
| `POST /api/auth/register` | | 1 | Đăng ký email + mật khẩu, gửi email xác minh |
| `POST /api/auth/login` | | 1 | Đăng nhập email + mật khẩu |
| `POST /api/auth/refresh` | | 1 | Đổi refresh token lấy cặp token mới (xoay vòng) |
| `POST /api/auth/logout` | | 1 | Đăng xuất thiết bị đang giữ refresh token |
| `POST /api/auth/email/verify` | | 1 | Xác minh email bằng token trong link |
| `POST /api/auth/email/resend` | ✓ | 1 | Gửi lại email xác minh |
| `POST /api/auth/password/forgot` | | 1 | Gửi link đặt lại mật khẩu |
| `POST /api/auth/password/reset` | | 1 | Đặt mật khẩu mới bằng token trong link |
| `GET /api/me` | ✓ | 1 | **Lấy profile** (kèm các cách đăng nhập đã liên kết) |
| `PATCH /api/me` | ✓ | 1 | Sửa tên, avatar |
| `DELETE /api/me` | ✓ | 1 | Xoá tài khoản |
| `PUT /api/me/password` | ✓ | 1 | Đổi mật khẩu (hoặc đặt mật khẩu lần đầu) |
| `GET /api/me/sessions` | ✓ | 1 | Danh sách thiết bị đang đăng nhập |
| `DELETE /api/me/sessions/:id` | ✓ | 1 | Đăng xuất 1 thiết bị |
| `DELETE /api/me/sessions` | ✓ | 1 | Đăng xuất mọi thiết bị **khác** |
| `GET /api/admin/users` | admin | 1 | Danh sách user, tìm kiếm |
| `PATCH /api/admin/users/:id/role` | admin | 1 | Đổi quyền user |
| `POST /api/auth/social/google` | | 2 | Đăng nhập Google (`{ idToken }`) |
| `POST /api/me/identities/:provider` | ✓ | 2 | Liên kết Google/Zalo vào tài khoản đang đăng nhập |
| `DELETE /api/me/identities/:provider` | ✓ | 2 | Huỷ liên kết |
| `POST /api/auth/phone/otp` | | 3 | Gửi OTP tới SĐT để đăng nhập |
| `POST /api/auth/phone/verify` | | 3 | Nhập OTP → đăng nhập (chưa có tài khoản thì tự tạo) |
| `POST /api/me/phone/otp` | ✓ | 3 | Gửi OTP để gắn SĐT vào tài khoản |
| `POST /api/me/phone/verify` | ✓ | 3 | Nhập OTP → gắn SĐT |
| `DELETE /api/me/phone` | ✓ | 3 | Gỡ SĐT |
| `POST /api/auth/social/zalo` | | 4 | Đăng nhập Zalo Mini App (`{ accessToken, phoneToken? }`) |
| `GET /health` | | 1 | `{ status: "ok" }` |

"Cần đăng nhập" = gửi header `Authorization: Bearer <accessToken>`.

```json
// POST /api/auth/login, /api/auth/social/google, /api/auth/phone/verify ... đều trả dạng này
{
  "user": {
    "id": "9915ca25-cdc9-49cc-83ab-0a24722fcf4b",
    "email": "an@example.com",
    "emailVerified": true,
    "phone": "84912345678",
    "name": "An",
    "avatarUrl": null,
    "role": "user",
    "hasPassword": true,
    "createdAt": "2026-11-26T07:14:28.961Z"
  },
  "tokens": {
    "accessToken": "eyJhbGciOiJIUzI1NiIs...",
    "refreshToken": "1c9e0f3a-6b1d-4c1e-9a77-2f0a1b2c3d4e.mX2k...43 ký tự",
    "expiresIn": 900
  },
  "isNewUser": false
}
```

`isNewUser` chỉ có ở các route đăng nhập Google, SĐT và Zalo. Client dùng nó để biết có cần mở màn hình chào mừng / điền thông tin hay không.

## Khái niệm chính

| Khái niệm | Là gì | Lưu ở đâu |
| --- | --- | --- |
| **User** | Một con người. Có thể có email, SĐT, mật khẩu (đều có thể trống) | `users` |
| **Identity** | Một tài khoản bên ngoài (Google, Zalo) gắn với user | `auth_identities` |
| **Session** | Một thiết bị đang đăng nhập | `sessions` |
| **Access token** | JWT sống 15 phút, gửi kèm mọi request. Server chỉ kiểm tra chữ ký, **không tra DB** | Chỉ ở client |
| **Refresh token** | Chuỗi ngẫu nhiên sống 30 ngày, dùng để xin access token mới. **Mỗi lần dùng thì đổi cái mới** | Client giữ bản gốc, DB giữ hash |
| **Provider** | Một class xác minh token của bên ngoài (Google, Zalo) rồi trả về profile chuẩn hoá | `providers/*.provider.ts` |

## Kiến trúc

```mermaid
flowchart LR
    C[Web / Mini App] -->|login| AR[auth.routes]
    C -->|Bearer token| MR[me.routes]
    AR --> AS[AuthService]
    MR --> MS[MeService]
    AS -->|email+mật khẩu| U[(users)]
    AS -->|Google / Zalo| P[IdentityProvider]
    P -->|verify token| EXT[Google / Zalo API]
    AS -->|SĐT| OTP[OtpService] -->|gửi mã| ZNS[Zalo ZNS]
    AS --> SS[session.service]
    SS --> SE[(sessions)]
    SS -->|ký| JWT[access token JWT]
    AS -->|link email| M[Mailer SMTP]
```

**Luồng chung của mọi cách đăng nhập:**

```
xác minh danh tính (mật khẩu / Google / OTP / Zalo)
      → tìm user (hoặc gộp vào user có sẵn, hoặc tạo user mới)
      → startSession(user): tạo 1 dòng sessions + ký access token + sinh refresh token
      → trả { user, tokens }
```

**Vòng đời token phía client:**

```
gọi API với access token ── 200 ──→ OK
        │ 401 INVALID_TOKEN (hết 15 phút)
        ▼
POST /auth/refresh { refreshToken } ── 200 ──→ lưu cặp token mới, gọi lại API
        │ 401
        ▼
về màn hình đăng nhập
```

## Mô hình dữ liệu (cuối phase 4)

```mermaid
erDiagram
    users ||--o{ sessions : "đăng nhập trên"
    users ||--o{ auth_identities : "liên kết"
    users ||--o{ user_tokens : "link email"
    users {
        uuid id PK
        text email UK "NULL được (user SĐT/Zalo)"
        timestamptz email_verified_at
        text password_hash "NULL = không có mật khẩu"
        text phone UK "84xxxxxxxxx, chỉ khi đã xác minh"
        text name
        text avatar_url
        text role "user | admin"
    }
    sessions {
        uuid id PK
        uuid user_id FK
        text token_hash "SHA-256 của refresh token"
        text user_agent
        timestamptz expires_at
        timestamptz revoked_at
    }
    auth_identities {
        bigint id PK
        uuid user_id FK
        text provider "google | zalo"
        text provider_user_id
    }
    user_tokens {
        bigint id PK
        uuid user_id FK
        text purpose "verify_email | reset_password"
        text token_hash
        timestamptz expires_at
        timestamptz used_at
    }
    otp_codes {
        bigint id PK
        text phone
        text purpose "login | link"
        text code_hash "HMAC"
        int attempts
    }
    zalo_oa_tokens {
        int id PK "luôn = 1"
        text access_token
        text refresh_token
    }
```

## Các quyết định thiết kế

| Quyết định | Vì sao |
| --- | --- |
| Access token JWT 15 phút, **không tra DB** mỗi request | Nhanh, không tốn 1 câu query cho mỗi request. Đổi lại: đăng xuất / đổi mật khẩu thì access token cũ vẫn sống tối đa 15 phút |
| Refresh token **xoay vòng**, phát hiện dùng lại | Token bị lộ chỉ dùng được 1 lần. Kẻ trộm và chủ thật cùng dùng → server phát hiện, thu hồi cả phiên |
| Refresh token = `<sessionId>.<secret>`, DB chỉ lưu SHA-256 của secret | Tra DB bằng khoá chính. Lộ DB cũng không lấy được token |
| Mật khẩu băm bằng **scrypt** (có sẵn trong Node) | Không cần thư viện native như bcrypt/argon2. Chạy trên thread pool, không chặn event loop |
| Mã OTP lưu bằng **HMAC** + khoá bí mật | Mã 6 số chỉ có 1 triệu khả năng. Nếu lưu SHA-256 thuần, lộ DB là dò ngược ra mã trong vài giây |
| Bảng `auth_identities` riêng, **tự gộp theo email/SĐT đã xác minh** | 1 người = 1 tài khoản dù đăng nhập bằng cách nào. Chỉ gộp khi bên kia **xác nhận** email/SĐT, để chống chiếm tài khoản |
| Provider là interface `authenticate(body) → ExternalProfile` | Thêm cách đăng nhập mới = viết 1 class + thêm 1 dòng. Không phải sửa service hay route |
| Mọi thứ gọi ra ngoài (SMTP, Google, Zalo, ZNS) đều đi qua interface, tiêm vào `createApp(deps)` | Test chạy không cần mạng, không cần credentials |
| Rate limit theo IP (`express-rate-limit`) **và** theo SĐT (đếm trong DB) | Mỗi tin ZNS tốn tiền. Chỉ chặn theo IP thì kẻ xấu đổi IP là spam được |

## Mã lỗi

| HTTP | `code` | Khi nào |
| --- | --- | --- |
| 400 | `INVALID_JSON` | Body không phải JSON hợp lệ |
| 422 | `VALIDATION_ERROR` | Body/params sai schema. `details` = `[{ path, message }]` |
| 401 | `UNAUTHORIZED` | Thiếu header `Authorization` |
| 401 | `INVALID_TOKEN` | Access token sai / hết hạn → client gọi `/auth/refresh` |
| 401 | `INVALID_CREDENTIALS` | Sai email hoặc mật khẩu (không nói rõ cái nào sai) |
| 401 | `INVALID_REFRESH_TOKEN` | Refresh token sai / hết hạn / đã thu hồi → về màn đăng nhập |
| 401 | `REFRESH_TOKEN_REUSED` | Refresh token cũ bị dùng lại → cả phiên đã bị thu hồi |
| 401 | `WRONG_PASSWORD` | Sai mật khẩu hiện tại (đổi mật khẩu, xoá tài khoản) |
| 401 | `INVALID_PROVIDER_TOKEN` | Token Google/Zalo không hợp lệ |
| 403 | `FORBIDDEN` | Không đủ quyền (vd: user thường gọi `/api/admin`) |
| 404 | `USER_NOT_FOUND`, `SESSION_NOT_FOUND`, `IDENTITY_NOT_FOUND`, `PHONE_NOT_FOUND` | Không tìm thấy |
| 404 | `UNKNOWN_PROVIDER` | Provider không tồn tại hoặc chưa cấu hình |
| 409 | `EMAIL_TAKEN` | Email đã đăng ký |
| 409 | `IDENTITY_IN_USE`, `PROVIDER_ALREADY_LINKED` | Tài khoản Google/Zalo đã thuộc user khác / user đã liên kết tài khoản khác |
| 409 | `PHONE_IN_USE` | SĐT đã thuộc user khác |
| 400 | `INVALID_TOKEN` | Link email sai / hết hạn / đã dùng |
| 400 | `EMAIL_ALREADY_VERIFIED`, `NO_EMAIL`, `EMAIL_REQUIRED` | Thao tác email không hợp lệ |
| 400 | `LAST_LOGIN_METHOD` | Không gỡ được cách đăng nhập cuối cùng |
| 400 | `CANNOT_CHANGE_OWN_ROLE` | Admin tự đổi quyền mình |
| 400 | `OTP_INVALID` | Mã OTP sai / hết hạn / hết lượt nhập |
| 400 | `INVALID_PHONE_TOKEN`, `PHONE_ALREADY_LINKED` | Phone token Zalo hết hạn / SĐT đã gắn rồi |
| 429 | `TOO_MANY_REQUESTS` | Vượt rate limit theo IP |
| 429 | `OTP_COOLDOWN`, `OTP_LIMIT` | Xin OTP quá nhanh (< 60 giây) / quá nhiều (> 5 lần/giờ) |
| 503 | `OTP_SEND_FAILED`, `PROVIDER_UNAVAILABLE` | ZNS / Zalo không phản hồi |
| 500 | `INTERNAL_ERROR` | Bug. Không trả chi tiết, xem log |

## Cây thư mục cuối cùng

```
src/
  app.ts, server.ts, errors.ts
  config/env.ts, logger.ts
  db/pool.ts, migrate.ts
  lib/
    password.ts      # scrypt
    crypto.ts        # randomToken, sha256, safeEqual
    mailer.ts        # Mailer interface + SmtpMailer        (bước 5)
    phone.ts         # chuẩn hoá SĐT VN                       (bước 8)
    http.ts          # fetchJson + timeout                    (bước 8)
  middleware/
    error-handler.ts
    auth.ts          # requireAuth, requireRole, currentAuth
    rate-limit.ts                                            (bước 6)
  types/express.d.ts # req.auth
  modules/
    health/health.routes.ts
    users/users.repo.ts
    auth/
      auth.routes.ts, auth.schema.ts, auth.service.ts
      tokens.ts                 # ký/verify JWT, định dạng refresh token
      session.service.ts        # startSession, refreshSession, endSession
      sessions.repo.ts
      user-tokens.repo.ts       # token link email               (bước 5)
      emails.ts                 # nội dung email                (bước 5)
      identities.repo.ts                                         (bước 7)
      providers/
        identity-provider.ts    # ★ interface chung               (bước 7)
        google.provider.ts                                       (bước 7)
        zalo.provider.ts                                         (bước 9)
    me/me.routes.ts, me.schema.ts, me.service.ts
    admin/admin.routes.ts                                        (bước 6)
    otp/                                                         (bước 8)
      otp.service.ts, otp.repo.ts
      otp-sender.ts             # interface + ConsoleOtpSender
      zns-otp-sender.ts         # gửi qua Zalo ZNS
      zalo-oa-token.ts          # giữ + tự refresh token OA
migrations/001_users_sessions.sql … 004_phone_otp.sql
tests/*.test.ts
```

Deploy (Docker, GitHub Actions, VPS, Caddy) làm giống **bước 8 của guide giá vàng** ([../gold-price/BUILD-GUIDE-GOLDEN-PRICE.md](../gold-price/BUILD-GUIDE-GOLDEN-PRICE.md)). Khác ở 2 chỗ: bổ sung các biến env của auth vào `.env` trên VPS, và đặt `TRUST_PROXY=1` vì app đứng sau Caddy.
