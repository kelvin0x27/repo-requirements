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
| [README.md → Deploy](#deploy) | | | Docker, GitHub Actions (CI + deploy), chuẩn bị VPS, `.env` production đầy đủ, vận hành |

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
    C["Web / Mini App"] -->|đăng nhập| AS["AuthService"]
    C -->|Bearer token| MS["MeService"]
    AS --> P["Provider<br/>Google / Zalo"]
    AS --> OTP["OtpService → ZNS"]
    AS --> M["Mailer SMTP"]
    AS --> SS["session.service"]
    AS & MS & SS --> DB[("Postgres")]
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
    USERS ||--o{ SESSIONS : logs_in_on
    USERS ||--o{ USER_TOKENS : receives
    USERS ||--o{ AUTH_IDENTITIES : links

    USERS {
        uuid id PK
        text email UK "nullable"
        timestamptz email_verified_at "nullable"
        text password_hash "nullable"
        text phone UK "nullable, 84xxxxxxxxx"
        text name
        text avatar_url "nullable"
        text role "user | admin"
        timestamptz created_at
        timestamptz updated_at
    }
    SESSIONS {
        uuid id PK
        uuid user_id FK
        text token_hash "SHA-256"
        text user_agent "nullable"
        text ip "nullable"
        timestamptz created_at
        timestamptz last_used_at
        timestamptz expires_at
        timestamptz revoked_at "nullable"
    }
    USER_TOKENS {
        bigint id PK
        uuid user_id FK
        text purpose "verify_email | reset_password"
        text token_hash UK "SHA-256"
        timestamptz expires_at
        timestamptz used_at "nullable"
        timestamptz created_at
    }
    AUTH_IDENTITIES {
        bigint id PK
        uuid user_id FK
        text provider "google | zalo"
        text provider_user_id
        text email "nullable"
        timestamptz created_at
        timestamptz last_login_at
    }
    OTP_CODES {
        bigint id PK
        text phone
        text purpose "login | link"
        text code_hash "HMAC"
        int attempts
        timestamptz expires_at
        timestamptz consumed_at "nullable"
        timestamptz created_at
    }
    ZALO_OA_TOKENS {
        int id PK "always 1"
        text access_token
        text refresh_token
        timestamptz expires_at
        timestamptz updated_at
    }
```

`OTP_CODES` và `ZALO_OA_TOKENS` không có khoá ngoại tới `USERS`: lúc xin OTP đăng nhập có thể chưa có user, còn token OA là cấu hình của server (luôn đúng 1 dòng).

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
docker-compose.yml                        # dev: Postgres + Mailpit
Dockerfile, .dockerignore                 # deploy
docker-compose.prod.yml, Caddyfile        # deploy (chạy trên VPS)
.github/workflows/ci.yml, deploy.yml      # deploy
```

<a id="deploy"></a>

## Deploy: Docker + GitHub Actions + VPS

Làm sau khi xong phase nào cũng được. Deploy từ phase 1 thì để trống các biến của phase chưa làm.

**Đã kiểm tra:**

- Build image thật (277MB).
- Chạy `app` + `db` theo đúng `docker-compose.prod.yml`: 4 migration tự chạy, `/health` OK, đăng ký được.
- `NODE_ENV=production` + `OTP_SENDER=console` → app từ chối khởi động.
- Lint 2 workflow bằng `actionlint` 1.7.7: không lỗi.
- **Chưa** chạy trên GitHub Actions và VPS thật.

**Mục tiêu:**

- Mở PR → GitHub tự chạy `check`, `typecheck`, `test` (có Postgres), `build`. Đỏ thì không merge.
- Merge vào `main` → build image Docker → đẩy lên GHCR → SSH vào VPS → chạy bản mới → kiểm tra `/health`. Không phải SSH bằng tay.
- Web / Mini App gọi `https://<domain>/api/...`, có HTTPS tự động.

### Luồng

```mermaid
flowchart LR
    PR["Mở PR"] --> CI["CI: check, test, build"]
    M["Merge main"] --> D1["CI"] --> D2["Build image<br/>push GHCR"]
    D2 --> D3["SSH VPS<br/>compose pull + up"]
    D3 --> V3{"/health OK<br/>trong 60s?"}
    V3 -->|có| OK["✓ xong"]
    V3 -->|không| FAIL["✗ in log, job đỏ"]
```

Trên VPS:

```
Internet ──443──→ Caddy (HTTPS tự động) ──→ app:3000 ──→ db:5432 (Postgres, không mở ra ngoài)
                                              │  ↑
                                              │  127.0.0.1:3000 (chỉ để workflow kiểm tra /health)
                                              └──→ Internet: SMTP, Google, graph.zalo.me, ZNS, oauth.zaloapp.com
```

**Vì sao làm theo cách này:**

| Lựa chọn | Lý do |
| --- | --- |
| Build image trên GitHub, VPS chỉ `pull` | VPS không cần Node, pnpm hay source code. VPS yếu cũng không bị build làm treo |
| Tag image bằng commit SHA (không chỉ `latest`) | Biết chính xác bản nào đang chạy. Quay lại bản cũ chỉ cần đổi tag |
| Đẩy image lên GHCR | Miễn phí. Đăng nhập bằng `GITHUB_TOKEN` có sẵn trong workflow |
| Migration chạy lúc app khởi động (có advisory lock) | Deploy không cần bước migrate riêng |
| Caddy đứng trước app | HTTPS tự động. App phải đặt `TRUST_PROXY=1` để lấy đúng IP người dùng cho rate limit (bước 6) |

### File cần thêm vào repo

Thứ tự viết: `Dockerfile` → `.dockerignore` → `docker-compose.prod.yml` → `Caddyfile` → `.github/workflows/ci.yml` → `.github/workflows/deploy.yml`.

**`Dockerfile`**: build nhiều tầng (multi-stage).

| Tầng | Làm gì | Vì sao |
| --- | --- | --- |
| `build` | Cài **mọi** dependency, `pnpm build` ra `dist/` | Build cần `typescript`, `tsc-alias` (devDependencies) |
| `prod-deps` | `pnpm install --prod` | Chỉ lấy gói cần lúc chạy |
| cuối | Chỉ copy `node_modules` (prod) + `dist/` + `migrations/` + `package.json` | Image nhỏ, không có source TS, không có công cụ build |

Cần nhớ:

- **Thứ tự `COPY`:** copy `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` trước, chạy `pnpm install`, rồi mới copy `src`. Sửa code mà không đổi dependency thì Docker dùng lại cache của tầng install, build nhanh hơn.
- **`pnpm install --frozen-lockfile`:** lockfile lệch với `package.json` thì báo lỗi, thay vì tự cài bản khác.
- **`ENV NODE_ENV=production`:**
  - logger không dùng `pino-pretty` (gói này không có trong image);
  - `env.ts` bắt buộc `OTP_SENDER=zns`.
- **Phải `COPY migrations`:** `migrate()` đọc thư mục `/app/migrations`.
- **`USER node`:** không chạy bằng root.
- **`CMD ["node", ..., "dist/server.js"]`, không dùng `pnpm start`:** `SIGTERM` của `docker stop` tới thẳng app, nên `shutdown()` chạy và app tắt êm.
- **Phiên bản pnpm:** `pnpm@12.16.1` phải khớp `packageManager` trong `package.json`.

```dockerfile
# ---- Stage 1: build (cần devDependencies: typescript, tsc-alias) ----
FROM node:22-alpine AS build
WORKDIR /app
RUN npm install -g pnpm@12.16.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN pnpm build

# ---- Stage 2: chỉ cài dependencies cần lúc chạy ----
FROM node:22-alpine AS prod-deps
WORKDIR /app
RUN npm install -g pnpm@12.16.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod

# ---- Stage 3: image chạy thật (không pnpm, không TypeScript, không source) ----
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY migrations ./migrations
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "--enable-source-maps", "dist/server.js"]
```

**`.dockerignore`**: quan trọng nhất là **`.env`**, để mật khẩu và secret không lọt vào image.

```
node_modules
dist
coverage
tests
.env
.git
.github
*.log
```

**`docker-compose.prod.yml`**: file chạy trên VPS. File `docker-compose.yml` dùng cho dev (DB + Mailpit) vẫn giữ nguyên.

| Service | Ghi chú |
| --- | --- |
| `app` | `image: ${IMAGE}:${IMAGE_TAG}` lấy từ `.env` trên VPS. `DATABASE_URL` trỏ tới host `db` (tên service), không phải `localhost`. **`TRUST_PROXY: "1"`** đặt cứng ở đây vì luôn đứng sau Caddy. Cổng chỉ mở ở `127.0.0.1:3000` |
| `db` | Postgres 17, có volume. **Không** khai báo `ports`, nên Internet không chạm được DB. `depends_on: condition: service_healthy` để app chờ DB sẵn sàng rồi mới chạy migration |
| `caddy` | Mở cổng 80 và 443. Tự xin chứng chỉ Let's Encrypt cho `DOMAIN`, chuyển request vào `app:3000`, tự thêm header `X-Forwarded-For` |

Không có Mailpit: prod gửi email qua SMTP thật.

```yaml
services:
  app:
    image: ${IMAGE}:${IMAGE_TAG:-latest}
    restart: unless-stopped
    env_file: .env
    environment:
      NODE_ENV: production
      DATABASE_URL: postgres://${POSTGRES_USER}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB}
      TRUST_PROXY: "1" # đứng sau Caddy: lấy IP thật từ X-Forwarded-For (rate limit cần)
    ports:
      - "127.0.0.1:3000:3000" # chỉ localhost; ra Internet đi qua Caddy
    depends_on:
      db:
        condition: service_healthy

  db:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: ${POSTGRES_DB}
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}"]
      interval: 5s
      timeout: 3s
      retries: 10

  caddy: # reverse proxy + HTTPS tự động (Let's Encrypt)
    image: caddy:2-alpine
    restart: unless-stopped
    environment:
      DOMAIN: ${DOMAIN}
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
      - caddy_config:/config
    depends_on:
      - app

volumes:
  pgdata:
  caddy_data:
  caddy_config:
```

**`Caddyfile`**

```
{$DOMAIN} {
	encode gzip
	reverse_proxy app:3000
}
```

**`.github/workflows/ci.yml`**

- **Chạy khi:** có `pull_request`, hoặc khi workflow khác gọi tới (`workflow_call`).
- **Postgres cho test:** `services.postgres` có `POSTGRES_DB: auth_test`, map cổng `5435:5432`, khớp với `DATABASE_URL` trong `vitest.config.mts`. Các secret test (`JWT_SECRET`, `OTP_SECRET`...) đã nằm sẵn trong `vitest.config.mts`, CI không cần secret nào.
- **Các bước:** checkout → `pnpm/action-setup` (đọc version từ `packageManager`) → `setup-node` 22 có cache pnpm → `pnpm install --frozen-lockfile` → `check` → `typecheck` → `test` → `build`.

```yaml
name: CI

on:
  pull_request:
  workflow_call: # deploy.yml gọi lại workflow này trước khi build image

jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    services:
      postgres: # giống vitest.config.mts: localhost:5435/auth_test
        image: postgres:17-alpine
        env:
          POSTGRES_USER: app
          POSTGRES_PASSWORD: app
          POSTGRES_DB: auth_test
        ports:
          - 5435:5432
        options: >-
          --health-cmd "pg_isready -U app -d auth_test"
          --health-interval 5s
          --health-timeout 3s
          --health-retries 10
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4 # tự đọc version từ "packageManager" trong package.json
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm check
      - run: pnpm typecheck
      - run: pnpm test
      - run: pnpm build
```

**`.github/workflows/deploy.yml`**

- **Chạy khi:** push vào `main`, hoặc bấm tay (`workflow_dispatch`).
- **`concurrency`:** 2 lần push liền nhau thì deploy lần lượt, không chạy chồng lên nhau.
- **3 job, nối nhau bằng `needs`:**
  1. **`ci`:** gọi `./.github/workflows/ci.yml`. Test đỏ thì dừng, không build.
  2. **`build`:** login GHCR bằng `GITHUB_TOKEN` (cần `permissions: packages: write`), đẩy 2 tag `:<sha>` và `:latest`. Có cache `type=gha`.
  3. **`deploy`** (chạy trong `environment: production`):
     1. Ghi SSH key và `known_hosts` lấy từ secrets.
     2. `scp` file `docker-compose.prod.yml` và `Caddyfile` lên VPS.
     3. `docker login ghcr.io` trên VPS. Token truyền qua **stdin** nên không lộ trong lệnh.
     4. Trên VPS: dùng `sed` sửa `IMAGE` và `IMAGE_TAG` trong `.env` → `compose pull app` → `logout` → `compose up -d`.
     5. Gọi `curl 127.0.0.1:3000/health` tối đa 30 lần, mỗi lần cách 2 giây. Lên thì dọn image cũ. Không lên thì in 100 dòng log của app và job báo đỏ.

```yaml
name: Deploy

on:
  push:
    branches: [main]
  workflow_dispatch: # cho phép bấm tay trên tab Actions

concurrency: # 2 lần push liền nhau: deploy lần lượt, không chồng lên nhau
  group: deploy-production
  cancel-in-progress: false

jobs:
  ci:
    uses: ./.github/workflows/ci.yml

  build:
    needs: ci
    runs-on: ubuntu-latest
    timeout-minutes: 15
    permissions:
      contents: read
      packages: write # để push image lên GHCR
    steps:
      - uses: actions/checkout@v4
      - name: Tên image (GHCR bắt buộc chữ thường)
        run: echo "IMAGE=ghcr.io/${GITHUB_REPOSITORY,,}" >> "$GITHUB_ENV"
      - uses: docker/setup-buildx-action@v3
      - uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - uses: docker/build-push-action@v6
        with:
          context: .
          push: true
          tags: |
            ${{ env.IMAGE }}:${{ github.sha }}
            ${{ env.IMAGE }}:latest
          cache-from: type=gha
          cache-to: type=gha,mode=max

  deploy:
    needs: build
    runs-on: ubuntu-latest
    timeout-minutes: 10
    environment: production
    permissions:
      contents: read
      packages: read # VPS dùng token của job này để pull image
    env:
      SSH_TARGET: ${{ secrets.VPS_USER }}@${{ secrets.VPS_HOST }}
      APP_DIR: /opt/auth-server
    steps:
      - uses: actions/checkout@v4

      - name: Cài SSH key
        run: |
          install -m 700 -d ~/.ssh
          echo "${{ secrets.VPS_SSH_KEY }}" > ~/.ssh/id_ed25519
          chmod 600 ~/.ssh/id_ed25519
          echo "${{ secrets.VPS_KNOWN_HOSTS }}" > ~/.ssh/known_hosts

      - name: Copy file compose + Caddyfile lên VPS
        run: scp docker-compose.prod.yml Caddyfile "$SSH_TARGET:$APP_DIR/"

      - name: Cho VPS đăng nhập GHCR (token chỉ sống trong job này)
        run: |
          echo "${{ secrets.GITHUB_TOKEN }}" \
            | ssh "$SSH_TARGET" docker login ghcr.io -u "${{ github.actor }}" --password-stdin

      - name: Pull image mới + khởi động lại
        run: |
          ssh "$SSH_TARGET" bash -s -- "$APP_DIR" "ghcr.io/${GITHUB_REPOSITORY,,}" "$GITHUB_SHA" <<'EOF'
          set -euo pipefail
          APP_DIR=$1 IMAGE=$2 TAG=$3
          cd "$APP_DIR"

          # Ghi tag vào .env để lần `docker compose up` sau (kể cả chạy tay) vẫn đúng bản này
          sed -i "s|^IMAGE=.*|IMAGE=$IMAGE|; s|^IMAGE_TAG=.*|IMAGE_TAG=$TAG|" .env

          docker compose -f docker-compose.prod.yml pull app
          docker logout ghcr.io
          docker compose -f docker-compose.prod.yml up -d --remove-orphans

          # Chờ app khoẻ: migration chạy lúc khởi động, lỗi thì /health không lên
          for i in $(seq 1 30); do
            if curl -fsS http://127.0.0.1:3000/health; then
              echo; echo "Deployed $TAG"
              docker image prune -f
              exit 0
            fi
            sleep 2
          done
          echo "App không khoẻ sau 60s"
          docker compose -f docker-compose.prod.yml logs --tail 100 app
          exit 1
          EOF
```

### Chuẩn bị VPS (làm một lần, bằng tay)

Ví dụ dùng VPS Ubuntu 24.04, domain `auth.example.com`.

**1. Trỏ DNS.** Tạo bản ghi `A` `auth.example.com` → IP của VPS. Kiểm tra bằng `dig +short auth.example.com`.

**2. Cài Docker và tạo user `deploy`.** SSH vào VPS bằng root hoặc user có sudo:

```bash
curl -fsSL https://get.docker.com | sh
adduser --disabled-password --gecos "" deploy
usermod -aG docker deploy           # deploy chạy được docker không cần sudo
mkdir -p /opt/auth-server && chown deploy:deploy /opt/auth-server

ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw --force enable
```

> User trong group `docker` gần như có quyền root. Chỉ dùng user này để deploy, và chỉ để key của nó trong GitHub secrets.

**3. Tạo SSH key cho GitHub Actions.** Chạy trên **máy bạn**, không phải trên VPS:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/auth-deploy -C "github-actions-auth-server" -N ""
ssh-copy-id -i ~/.ssh/auth-deploy.pub deploy@<IP_VPS>
ssh -i ~/.ssh/auth-deploy deploy@<IP_VPS> docker ps    # phải chạy được, không hỏi mật khẩu
ssh-keyscan -H <IP_VPS>                                  # copy output, dùng cho VPS_KNOWN_HOSTS
```

**4. Tạo file `/opt/auth-server/.env` trên VPS.** Đăng nhập bằng user `deploy`. File này **không** nằm trong git. Tạo mỗi secret bằng `openssl rand -hex 32` (64 ký tự):

```bash
# /opt/auth-server/.env

# ---- Deploy ----
DOMAIN=auth.example.com
IMAGE=ghcr.io/<owner>/<repo>      # chữ thường; workflow tự ghi lại mỗi lần deploy
IMAGE_TAG=latest                  # workflow tự ghi SHA mỗi lần deploy

# ---- Chung (phase 1) ----
PORT=3000
LOG_LEVEL=info
CORS_ORIGIN=https://web-cua-ban.com            # nhiều origin: cách nhau bằng dấu phẩy, KHÔNG để *
JWT_SECRET=<openssl rand -hex 32>
ACCESS_TOKEN_TTL_MINUTES=15
REFRESH_TOKEN_TTL_DAYS=30
APP_URL=https://web-cua-ban.com                # link trong email trỏ về đây
AUTH_RATE_LIMIT_MAX=10
# TRUST_PROXY không ghi ở đây: docker-compose.prod.yml đã đặt = 1

# ---- Email (phase 1, bước 5) ----
SMTP_HOST=smtp.gmail.com                       # hoặc SMTP của SES / Mailgun / Zoho...
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=no-reply@rian.tech
SMTP_PASS=<app password>
MAIL_FROM="Rian <no-reply@rian.tech>"

# ---- Google (phase 2) ----
GOOGLE_CLIENT_IDS=<web-client-id>.apps.googleusercontent.com

# ---- SĐT + OTP qua ZNS (phase 3) ----
OTP_SECRET=<openssl rand -hex 32, KHÁC JWT_SECRET>
OTP_SENDER=zns                                 # production bắt buộc zns
ZALO_APP_ID=<app id gắn OA>
ZALO_APP_SECRET=<secret key app gắn OA>
ZALO_OA_REFRESH_TOKEN=<refresh token OA lấy lần đầu>
ZNS_OTP_TEMPLATE_ID=<template id>
ZNS_OTP_PARAM=otp

# ---- Zalo Mini App (phase 4) ----
ZALO_MINI_APP_SECRET=<secret key của Mini App>

# ---- Postgres ----
POSTGRES_USER=app
POSTGRES_PASSWORD=<openssl rand -hex 24>
POSTGRES_DB=auth
```

```bash
chmod 600 /opt/auth-server/.env
```

Lưu ý khi điền file `.env`:

- **`DATABASE_URL`, `NODE_ENV`, `TRUST_PROXY` không ghi ở đây.** `docker-compose.prod.yml` tự ghép `DATABASE_URL` từ các biến `POSTGRES_*`, và tự đặt 2 biến còn lại.
- **Deploy code của phase 1 hoặc 2:** các biến của phase sau (`OTP_*`, `ZALO_*`, `ZNS_*`) chưa được dùng, bỏ qua được.
- **Deploy code từ phase 3 trở đi:**
  - `OTP_SECRET` bắt buộc (≥ 32 ký tự), thiếu thì app không khởi động.
  - Production bắt buộc `OTP_SENDER=zns`, kèm `ZALO_APP_ID`, `ZALO_APP_SECRET`, `ZNS_OTP_TEMPLATE_ID`. Chưa có Zalo thì điền tạm giá trị bất kỳ cho 3 biến này. Server vẫn chạy, chỉ khi có người gọi `/phone/otp` mới lỗi 503.
- `GOOGLE_CLIENT_IDS` và `ZALO_MINI_APP_SECRET` để trống → 2 cách đăng nhập đó tự tắt.
- **Mật khẩu Postgres chỉ dùng chữ và số** (ví dụ `openssl rand -hex`). Các ký tự như `@`, `/`, `:` làm hỏng `DATABASE_URL`.
- **`ZALO_OA_REFRESH_TOKEN` chỉ được dùng 1 lần**, để nạp vào bảng `zalo_oa_tokens`. Sau lần refresh đầu tiên, giá trị trong file `.env` đã chết. Xem cạm bẫy bên dưới.

**5. Thêm secrets trên GitHub.** Vào repo → Settings → Secrets and variables → Actions → New repository secret:

| Secret | Giá trị |
| --- | --- |
| `VPS_HOST` | IP hoặc hostname của VPS |
| `VPS_USER` | `deploy` |
| `VPS_SSH_KEY` | Nội dung file `~/.ssh/auth-deploy` (**private** key, gồm cả dòng `BEGIN`/`END`) |
| `VPS_KNOWN_HOSTS` | Output của `ssh-keyscan -H <IP_VPS>` |

- `GITHUB_TOKEN` có sẵn, không cần tạo.
- Các secret của app (`JWT_SECRET`, Zalo...) **chỉ nằm trong `.env` trên VPS**, không đưa vào GitHub.
- Muốn mỗi lần deploy phải có người bấm duyệt: Settings → Environments → `production` → Required reviewers.

**6. Lần deploy đầu tiên.** Push vào `main` (hoặc vào tab Actions → Deploy → Run workflow). Xong thì kiểm tra:

```bash
curl https://auth.example.com/health
curl -X POST https://auth.example.com/api/auth/login \
  -H 'Content-Type: application/json' -d '{"email":"x@example.com","password":"wrong-pass"}'
# -> 401 INVALID_CREDENTIALS là đúng (server chạy, DB chạy)
```

**7. Tạo admin đầu tiên.** Người đó đăng ký tài khoản trước, sau đó chạy lệnh dưới trên VPS. Cuối cùng người đó đăng nhập lại (hoặc gọi refresh) để token mang quyền admin.

```bash
cd /opt/auth-server
docker compose -f docker-compose.prod.yml exec db psql -U app auth \
  -c "UPDATE users SET role='admin' WHERE email='ban@rian.tech';"
```

### Vận hành hằng ngày

Mọi lệnh chạy trên VPS, trong thư mục `/opt/auth-server`:

| Việc | Lệnh |
| --- | --- |
| Xem log | `docker compose -f docker-compose.prod.yml logs -f app` |
| Đang chạy bản nào | `grep IMAGE_TAG .env` → so với commit SHA trên GitHub |
| **Quay lại bản cũ** | Cách 1: GitHub → Actions → mở lần deploy cũ đã xanh → Re-run job `deploy`. Cách 2 (tay): sửa `IMAGE_TAG=<sha cũ>` trong `.env` → `docker compose -f docker-compose.prod.yml up -d` |
| Đổi biến môi trường | Sửa `.env` → `docker compose -f docker-compose.prod.yml up -d` (compose tự tạo lại container) |
| Backup DB | `docker compose -f docker-compose.prod.yml exec -T db pg_dump -U app auth \| gzip > backup-$(date +%F).sql.gz` |
| Vào psql | `docker compose -f docker-compose.prod.yml exec db psql -U app auth` |
| Xem token OA còn hạn tới khi nào | `... exec db psql -U app auth -c "SELECT expires_at, updated_at FROM zalo_oa_tokens"` |
| Đăng xuất 1 user khỏi mọi thiết bị | `... exec db psql -U app auth -c "UPDATE sessions SET revoked_at=now() WHERE user_id='<id>' AND revoked_at IS NULL"` (access token còn sống tối đa 15 phút) |
| Dọn dữ liệu hết hạn | `... exec db psql -U app auth -c "DELETE FROM sessions WHERE expires_at < now() - interval '30 days'; DELETE FROM otp_codes WHERE created_at < now() - interval '1 day'; DELETE FROM user_tokens WHERE expires_at < now() - interval '30 days';"` |

Muốn backup tự động mỗi ngày: thêm dòng backup ở trên vào `crontab -e` của user `deploy`. Nhớ thêm `cd /opt/auth-server &&` ở đầu dòng, và trong crontab phải viết `%` thành `\%`.

### Cạm bẫy khi deploy

- **Đổi `JWT_SECRET`** → mọi access token đang dùng bị từ chối ngay. Refresh token vẫn sống (vì nằm trong DB), nên client chỉ cần refresh 1 lần. Chỉ đổi khi nghi bị lộ.
- **Đổi `OTP_SECRET`** → mã OTP đang chờ nhập (tối đa 5 phút) không còn khớp. Không ảnh hưởng gì khác.
- **Restore DB từ bản backup cũ** → bảng `zalo_oa_tokens` quay về refresh token cũ, mà token đó **đã bị dùng** → không gửi được ZNS nữa. Sau khi restore, phải lấy refresh token OA mới:
  1. Đặt token mới vào `ZALO_OA_REFRESH_TOKEN`.
  2. Xoá dòng cũ: `DELETE FROM zalo_oa_tokens`.
  3. Khởi động lại: `up -d`.
- **Staging và prod dùng chung 1 OA** → 2 DB cùng xoay 1 refresh token và làm hỏng token của nhau. Staging phải dùng **app Zalo / OA riêng**.
  - Không giải quyết bằng cách cho staging chạy `NODE_ENV=development` + `OTP_SENDER=console` được: image prod không có `pino-pretty`, nên app không khởi động.
- **Chỉ chạy 1 replica `app`:**
  - Rate limit (`express-rate-limit`) lưu trong RAM, mỗi replica đếm riêng.
  - Token OA thì an toàn với nhiều replica (đã khoá bằng `FOR UPDATE` trong DB).
  - Cần scale thì xem [Mở rộng sau](04-ZALO-MINI-APP.md#mo-rong).
- **VPS đã có Nginx** (ví dụ đang chạy `mini-app-server`) → cổng 80/443 bị chiếm, Caddy không chạy được. Khi đó:
  1. Xoá service `caddy` khỏi compose.
  2. Thêm cấu hình dưới vào Nginx (header `X-Forwarded-For` là bắt buộc để `TRUST_PROXY=1` lấy đúng IP).
  3. Chạy `certbot --nginx -d auth.example.com` để có HTTPS.

  ```nginx
  server {
    server_name auth.example.com;
    location / {
      proxy_pass http://127.0.0.1:3000;
      proxy_set_header Host $host;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
      proxy_set_header X-Forwarded-Proto $scheme;
    }
  }
  ```
- **Mở cổng DB ra ngoài** (`ports: "5432:5432"` trong compose prod) → bot quét mật khẩu Postgres liên tục.
- **Tên image có chữ hoa** (`ghcr.io/MyOrg/...`) → GHCR từ chối. Workflow dùng `${GITHUB_REPOSITORY,,}` để đổi sang chữ thường.
- **Quên commit `pnpm-lock.yaml`** sau khi đổi dependency → CI báo lockfile lệch.
- **Đặt `VPS_SSH_KEY` bằng public key** (`.pub`) → lỗi `Permission denied (publickey)`.
- **VPS chặn kết nối ra ngoài** (một số nhà cung cấp chặn cổng 25/465/587) → không gửi được email. Kiểm tra bằng `nc -vz smtp.gmail.com 465` trên VPS.
- **Deploy có vài giây gián đoạn** lúc `up -d` thay container. Client đang gọi API sẽ nhận lỗi mạng và chỉ cần thử lại.

### Kiểm tra trước khi push (chạy ở máy)

```bash
pnpm check && pnpm typecheck && pnpm test && pnpm build  # giống CI
docker build -t auth-server:local .                       # build được image
```
