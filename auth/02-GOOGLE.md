# Phase 2 — Đăng nhập Google

[← Phase 1](01-SETUP-EMAIL-PASSWORD.md) · [README](README.md) · **Phase 2** · [Phase 3: SĐT + OTP →](03-PHONE-OTP-ZNS.md)

Cần làm xong [Phase 1](01-SETUP-EMAIL-PASSWORD.md) trước.

| Bước | Nội dung | Hướng dẫn | Đáp án |
| --- | --- | --- | --- |
| 7 | Đăng nhập Google, gộp tài khoản, liên kết / huỷ liên kết | [P1](#p1-b7) | [P2](#p2-b7) |

**Kết quả của phase:**

| Route | Làm gì |
| --- | --- |
| `POST /api/auth/social/google { idToken }` | Đăng nhập. Lần đầu thì tạo user, hoặc gộp vào user có cùng email |
| `POST /api/me/identities/google { idToken }` | Đang đăng nhập (bằng email chẳng hạn) → liên kết thêm Google |
| `DELETE /api/me/identities/google` | Huỷ liên kết (không cho huỷ cách đăng nhập cuối cùng) |
| `GET /api/me` | Thêm `hasPassword` và `identities: [{ provider, email, linkedAt }]` |
| `PUT /api/me/password` | User chỉ có Google được **đặt mật khẩu lần đầu** (không cần `currentPassword`) |

---

# PHẦN 1. HƯỚNG DẪN TỰ LÀM

## Chuẩn bị bên Google (làm một lần, bằng tay)

1. Vào Google Cloud Console, tạo (hoặc chọn) project.
2. **APIs & Services → OAuth consent screen**: điền tên app, email hỗ trợ, logo. Chọn loại **External**.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - **Web application**:
     - **Authorized JavaScript origins**: thêm `http://localhost:5173` (dev) và domain web thật.
     - Không cần redirect URI, vì mình dùng ID token chứ không dùng redirect.
   - App Android / iOS (nếu có) thì tạo thêm client ID riêng cho từng nền tảng.
4. Copy **mọi Client ID** vào `GOOGLE_CLIENT_IDS`, cách nhau bằng dấu phẩy. **Không cần Client Secret**: kiểm tra ID token chỉ cần khoá công khai của Google.

## Flow: client gửi ID token, server kiểm tra

```mermaid
sequenceDiagram
    participant W as Web
    participant G as Google
    participant S as Auth server
    W->>G: Popup đăng nhập
    G-->>W: idToken
    W->>S: POST /social/google { idToken }
    S->>G: Lấy khoá công khai (có cache)
    S->>S: Verify chữ ký, aud, exp
    S->>S: Tìm / gộp / tạo user
    S-->>W: { user, tokens, isNewUser }
```

**Vì sao không dùng flow redirect?** Phải xử lý callback, `state`, PKCE, mini-app lại khó redirect. Mình chỉ cần biết "người này là ai", nên ID token là đủ.

**Phía client (tham khảo, chưa chạy thử trong guide này):**

```html
<script src="https://accounts.google.com/gsi/client" async></script>
<script>
  window.onload = () => {
    google.accounts.id.initialize({
      client_id: "<WEB_CLIENT_ID>",
      callback: async ({ credential }) => {
        const res = await fetch("/api/auth/social/google", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken: credential }),
        });
        // lưu res.tokens như login thường
      },
    });
    google.accounts.id.renderButton(document.getElementById("google-btn"), { theme: "outline" });
  };
</script>
```

## Gộp tài khoản

Đây là phần quan trọng nhất của phase này. Khi có người đăng nhập Google, server xử lý theo thứ tự:

| # | Tình huống | Xử lý |
| --- | --- | --- |
| 1 | `(google, sub)` đã có trong `auth_identities` | Trả user đó (`isNewUser: false`). Cập nhật `last_login_at` |
| 2 | Profile **không có email**, hoặc Google **không** xác nhận email (`emailVerified !== true`) | Bước 7: trả `400 EMAIL_NOT_VERIFIED`. Từ bước 8 (khi `users.email` được NULL): tạo user mới **không có email**, không gộp. Chỉ xét sau (1), nên identity đã liên kết vẫn đăng nhập được |
| 3 | Có user cùng email, user đó **đã** xác minh email | Liên kết Google vào user đó (`attachIdentity`). Mật khẩu cũ vẫn dùng được. `isNewUser: false` |
| 4 | Như (3) nhưng user đó **chưa** xác minh email | **Xoá mật khẩu**, đánh dấu email đã xác minh, **thu hồi mọi phiên**, rồi liên kết (`attachIdentity`). `isNewUser: false` |
| 3b, 4b | Như (3)/(4) nhưng user đó **đã liên kết một tài khoản Google khác** (khác `sub`) | `409 PROVIDER_ALREADY_LINKED`. Lỗi ném trong transaction nên các thay đổi của (4) cũng bị rollback: mật khẩu, trạng thái email, các phiên giữ nguyên |
| 5 | Không khớp gì | Tạo user mới: email đã xác minh, `password_hash = NULL`, tên và avatar lấy từ Google. Trả `isNewUser: true` |

**Vì sao có trường hợp (4)?** Kịch bản chiếm tài khoản:

1. Kẻ gian đăng ký `nannhan@gmail.com` + mật khẩu của hắn. Hắn không xác minh được email (không vào được hộp thư của nạn nhân).
2. Nạn nhân sau đó bấm "Đăng nhập với Google" bằng đúng `nannhan@gmail.com`.
3. Nếu chỉ liên kết rồi thôi, kẻ gian vẫn đăng nhập được vào tài khoản của nạn nhân bằng mật khẩu hắn đặt.

Vì vậy: Google vừa chứng minh nạn nhân sở hữu email, còn mật khẩu kia do người **chưa chứng minh được gì** đặt → xoá mật khẩu và đá mọi phiên ra.

**Vì sao chỉ gộp khi `email_verified: true`?** Một số tài khoản Google (ví dụ Google Workspace của công ty khác) có thể mang một email bất kỳ chưa được xác minh. Gộp theo email đó thì ai cũng có thể chiếm tài khoản của người khác.

**Vì sao định danh bằng `sub`, không bằng email?** Người dùng đổi email của tài khoản Google được, còn `sub` thì không bao giờ đổi.

**Vì sao có (3b, 4b)?** Ví dụ: user đăng ký `an@gmail.com`, liên kết tài khoản Google A (email khác). Sau đó đăng nhập bằng tài khoản Google B có email `an@gmail.com`. Ràng buộc `UNIQUE (user_id, provider)` không cho user có 2 tài khoản Google. Không kiểm tra trước thì INSERT dính lỗi UNIQUE, mà `loginWithProvider` lại coi lỗi UNIQUE là "2 request chạy song song" → chạy lại, lần 2 vẫn lỗi → `500`. Kiểm tra trước để trả `409` rõ ràng.

<a id="p1-b7"></a>

## Bước 7. Đăng nhập Google

**Luồng `POST /api/auth/social/:provider`:**

```
findProvider ── không có provider tên đó ──→ 404 UNKNOWN_PROVIDER
      │
      ▼
provider.authenticate(body) ── token sai ──→ 401 INVALID_PROVIDER_TOKEN
      │ ExternalProfile
      ▼
findOrCreateUser (trong 1 transaction, theo bảng gộp tài khoản ở trên)
      │   ├─ email chưa xác minh ──→ 400 EMAIL_NOT_VERIFIED
      │   ├─ attachIdentity: user đã có Google khác ──→ 409 PROVIDER_ALREADY_LINKED
      │   └─ lỗi UNIQUE (2 request lần đầu chạy cùng lúc) ──→ chạy lại 1 lần
      ▼
startSession → { user, tokens, isNewUser }
```

### 7.1. env (`.env.example` + `src/config/env.ts`)

- `.env.example` thêm dòng `GOOGLE_CLIENT_IDS=` (để trống).
- `env.ts` thêm `GOOGLE_CLIENT_IDS`: chuỗi, mặc định rỗng, rồi biến thành mảng `string[]`: tách theo dấu phẩy, trim từng phần, bỏ phần rỗng. **Mảng rỗng = tắt login Google** (route trả `404 UNKNOWN_PROVIDER`).

### 7.2. `migrations/003_auth_identities.sql`

1. `ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL`: user Google không có mật khẩu.
2. Bảng `auth_identities`:

| Cột | Ghi chú |
| --- | --- |
| `id BIGSERIAL PRIMARY KEY` | |
| `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE` | |
| `provider TEXT NOT NULL` | `'google'`, `'zalo'` |
| `provider_user_id TEXT NOT NULL` | Google: `sub`. Zalo: id theo app |
| `email TEXT` (được NULL) | Email bên provider lúc liên kết. Chỉ để hiển thị ("Đã liên kết với an@gmail.com") |
| `created_at`, `last_login_at` | `TIMESTAMPTZ NOT NULL DEFAULT now()` |
| `UNIQUE (provider, provider_user_id)` | 1 tài khoản Google chỉ thuộc 1 user |
| `UNIQUE (user_id, provider)` | 1 user chỉ liên kết được 1 tài khoản Google |

### 7.3. `users.repo.ts`

- `UserRow`: `password_hash` giờ được `null` (null = chỉ đăng nhập bằng Google/Zalo).
- `toPublicUser` thêm `hasPassword` (true khi `password_hash` khác null), đặt sau `role`, trước `createdAt`. Client dùng nó để hiện "Đổi mật khẩu" hay "Đặt mật khẩu".
- **`create`**: `input` có thêm 2 field không bắt buộc `avatarUrl`, `emailVerified`; `passwordHash` được `null`.
  - INSERT thêm cột `avatar_url` (thiếu thì `null`) và `email_verified_at`.
  - `email_verified_at` = `now()` khi `emailVerified` là true, ngược lại để NULL (dùng `CASE WHEN ... THEN now() END` ngay trong câu INSERT).
  - `register` không đổi gì (không truyền 2 field mới → user chưa xác minh, không có avatar như cũ).
- **`updatePassword`**: chỉ đổi kiểu, `passwordHash` được `null`. Truyền `null` để xoá mật khẩu (trường hợp 4).
- `findById`, `findByEmail`, `markEmailVerified` giữ nguyên (đã nhận `db` tuỳ chọn từ phase 1); `findOrCreateUser` gọi chúng với `tx`.

### 7.4. `src/modules/auth/providers/identity-provider.ts` ★

Đây là "core chung", giống `BaseSource` bên guide giá vàng.

Cả 3 đều `export`:

| Tên | Loại | Nội dung |
| --- | --- | --- |
| `ProviderName` | `type` | `"google"` hoặc `"zalo"` |
| `ExternalProfile` | `interface` | Profile chuẩn hoá mà mọi provider trả về: `provider`, `providerUserId` (id ổn định bên provider), `email` (không bắt buộc, luôn chữ thường), `emailVerified`, `name` và `avatarUrl` (không bắt buộc) |
| `IdentityProvider` | `interface` | Có `name` (readonly, kiểu `ProviderName`) và hàm `authenticate(body)` trả về `ExternalProfile` |

- `authenticate` nhận **body thô** của request: mỗi provider tự validate body bằng zod (Google cần `idToken`, Zalo cần `accessToken` + `phoneToken`).
- Token sai thì ném `UnauthorizedError` với code `INVALID_PROVIDER_TOKEN` (401).

**`findProvider`** (export)

- **Nhận:** danh sách `providers` và `name`. `name` là chuỗi lấy thẳng từ URL, chưa phải `ProviderName`.
- **Trả về:** provider có `name` trùng.
- **Lỗi:** không thấy (gồm cả trường hợp chưa cấu hình env) → `NotFoundError`, `404 UNKNOWN_PROVIDER`.

### 7.5. `src/modules/auth/providers/google.provider.ts`: `GoogleProvider`

**`Body`** (const cấp module, không export): schema zod của body, chỉ có `idToken` là chuỗi dài 1–4096 ký tự.

**`GoogleTokenVerifier`** (export, `interface`): phần của `OAuth2Client` (thư viện `google-auth-library`) mà mình dùng, tức chỉ hàm `verifyIdToken` nhận `idToken` + `audience` (mảng client ID) và trả về object có `getPayload()`. Tách interface ra để test truyền bản giả, không phải gọi Google.

**`GoogleProvider`** (export, `class`, implement `IdentityProvider`)

- `name` là `"google"`.
- **Constructor** nhận `clientIds` (danh sách client ID) và `client` kiểu `GoogleTokenVerifier`, mặc định là một `OAuth2Client` mới.

**`authenticate`**

- **Nhận:** body thô.
- **Trả về:** `ExternalProfile`.
- **Lỗi:** body sai → `ZodError` (422, error handler lo). Verify lỗi hoặc payload không có `sub` → `401 INVALID_PROVIDER_TOKEN`.
- **Làm thế nào:**
  1. Parse body bằng `Body`, lấy `idToken`.
  2. Gọi `verifyIdToken` với `idToken` và `audience` là `clientIds`, rồi lấy payload. Bọc trong `try`: mọi lỗi → 401 như trên.
  3. Payload không có `sub` → 401 như trên.
  4. Trả profile: `provider` là `"google"`; `providerUserId` lấy `sub` (không dùng email làm id); `email` là email chữ thường; `emailVerified` chỉ true khi `email_verified` **đúng bằng** `true` (không dùng truthy); `name` lấy `name`; `avatarUrl` lấy `picture`.
- `verifyIdToken` tự lo:
  - tải và cache khoá công khai của Google;
  - kiểm tra chữ ký, `exp`, `iss` (`accounts.google.com`), `aud` (thuộc danh sách client ID).
- **Bắt buộc truyền `audience`.** Không truyền thì ID token mà Google cấp cho **app khác** (ví dụ một app lừa đảo) cũng được chấp nhận ở server mình.

### 7.6. `src/modules/auth/identities.repo.ts`

**`IdentityRow`** (export, `interface`): 1 dòng của `auth_identities`, đủ các cột ở 7.2 (`id`, `user_id`, `provider` kiểu `ProviderName`, `provider_user_id`, `email` được null, `created_at`, `last_login_at`).

**`identitiesRepo`** (export): mọi hàm nhận `db` tuỳ chọn ở cuối (mặc định `pool`) để chạy được trong transaction.

| Hàm | Nhận | Trả về | Làm gì |
| --- | --- | --- | --- |
| `touch` | `provider`, `providerUserId` | dòng tìm được hoặc `undefined` | Tìm theo cặp `(provider, provider_user_id)` **và** cập nhật `last_login_at` trong cùng 1 câu UPDATE ... RETURNING. Dùng khi đăng nhập |
| `find` | `provider`, `providerUserId` | dòng hoặc `undefined` | Chỉ tìm, không cập nhật `last_login_at`. Dùng khi liên kết |
| `create` | `{ userId, provider, providerUserId, email? }` | không trả gì | INSERT 1 dòng, thiếu `email` thì lưu NULL. Vi phạm UNIQUE thì để lỗi `23505` bay ra cho service bắt |
| `listForUser` | `userId` | mảng `IdentityRow` | Mọi identity của user, sắp theo `created_at` |
| `delete` | `userId`, `provider` | `boolean` | Xoá identity của user cho provider đó; true khi xoá đúng 1 dòng |

### 7.7. `auth.service.ts`

- Helper mới cấp module **`isUniqueViolation`**: true khi lỗi có `code` bằng `PG_UNIQUE_VIOLATION` (`23505`). `register` đổi sang dùng helper này (thay cho so sánh `code` viết tay ở phase 1); logic `409 EMAIL_TAKEN` giữ nguyên.
- `AuthDeps` thêm `providers` (mảng `IdentityProvider`).
- **`login`**: user có thể không có mật khẩu (`password_hash` NULL). Khi đó vẫn băm 1 lần với `DUMMY_PASSWORD_HASH` (như khi không có user) để thời gian trả lời giống nhau. Điều kiện lỗi đổi thành "không có user **hoặc** user không có mật khẩu **hoặc** sai mật khẩu" → `401 INVALID_CREDENTIALS`.

**`loginWithProvider`**

- **Nhận:** `providerName` (chuỗi từ URL), `body` thô, `client` (`ClientInfo`).
- **Trả về:** `{ user, tokens, isNewUser }` (`user` qua `toPublicUser`, `tokens` từ `startSession`).
- **Lỗi:** `404 UNKNOWN_PROVIDER`, `401 INVALID_PROVIDER_TOKEN`, `400 EMAIL_NOT_VERIFIED`, `409 PROVIDER_ALREADY_LINKED`.
- **Làm thế nào:**
  1. `findProvider` theo `providerName` trong `deps.providers`, gọi `authenticate(body)` → `profile`. Bước này nằm **ngoài** transaction (gọi mạng).
  2. Chạy `findOrCreateUser(profile, tx)` trong `withTransaction`.
  3. Lỗi ở bước 2: không phải `isUniqueViolation` → ném lại. Là lỗi UNIQUE → chạy lại bước 2 đúng 1 lần (lần 2 lỗi thì để bay ra).
  4. `startSession` cho user tìm được, trả kết quả.
- **Vì sao chạy lại?** 2 request "đăng nhập Google lần đầu" chạy cùng lúc thì cả 2 đều thấy "chưa có user" và cùng INSERT. Request thua dính lỗi UNIQUE, transaction của nó bị rollback. Chạy lại thì lần này nó tìm thấy user ở bước (1) của bảng gộp.

**`findOrCreateUser`** (private)

- **Nhận:** `p` (`ExternalProfile`), `tx`. Mọi câu SQL đều chạy trên `tx`.
- **Trả về:** `{ user, isNewUser }` (`user` là `UserRow`).
- **Lỗi:** `400 EMAIL_NOT_VERIFIED`; `409 PROVIDER_ALREADY_LINKED` (từ `attachIdentity`).
- **Làm thế nào** (đúng theo bảng gộp tài khoản):
  1. `identitiesRepo.touch` theo `(provider, providerUserId)`. Có identity và `usersRepo.findById` ra user → trả user đó, `isNewUser: false`. (Có identity mà không ra user thì đi tiếp.)
  2. Profile không có email hoặc `emailVerified` không true → `400 EMAIL_NOT_VERIFIED`.
  3. `usersRepo.findByEmail`. Có user `existing`:
     - Nếu `existing` **chưa** xác minh email, theo thứ tự: `usersRepo.updatePassword` về null, `usersRepo.markEmailVerified`, `sessionsRepo.revokeAllForUser` thu hồi **mọi** phiên (không chừa phiên nào).
     - `attachIdentity(existing.id, p, tx)`.
     - Đọc lại user bằng `findById` (vì có thể vừa đổi mật khẩu / xác minh) → trả `isNewUser: false`.
  4. Không có: `usersRepo.create` với email của profile, `passwordHash` null, `avatarUrl` của profile, `emailVerified` true. Tên lấy `name` đã trim; rỗng thì lấy phần trước `@` của email; vẫn rỗng thì `"User"`. Rồi gọi thẳng `identitiesRepo.create` (user mới chắc chắn chưa có identity nào, không cần `attachIdentity`) → trả `isNewUser: true`.

**`attachIdentity`** (private, mới)

- **Nhận:** `userId` (user **có sẵn**, tìm được qua email), `p`, `tx`.
- **Trả về:** không trả gì.
- **Lỗi:** `409 PROVIDER_ALREADY_LINKED`.
- **Làm thế nào:**
  1. `identitiesRepo.listForUser(userId, tx)`.
  2. Đã có identity cùng `provider` (tức một tài khoản Google **khác**, vì bước 1 của `findOrCreateUser` đã không tìm thấy `sub` này) → ném `409 PROVIDER_ALREADY_LINKED`.
  3. Ngược lại `identitiesRepo.create` với `userId`, `provider`, `providerUserId`, `email` của profile.
- **Vì sao ném lỗi ngay trong transaction?** Ở trường hợp (4), mật khẩu đã bị xoá, email đã được đánh dấu xác minh, phiên đã bị thu hồi **trước** khi gọi `attachIdentity`. Ném lỗi trong `tx` thì toàn bộ bị rollback: tài khoản giữ nguyên như chưa có gì xảy ra.
- **Vì sao không để UNIQUE `(user_id, provider)` tự chặn?** Lỗi UNIQUE sẽ bị `loginWithProvider` hiểu nhầm là "2 request song song", chạy lại, rồi lỗi lần 2 bay ra thành 500.

### 7.8. `auth.routes.ts`

Thêm `POST /social/:provider` (đặt sau `/login`, có middleware `limit` như `/login`): gọi `loginWithProvider` với tên provider lấy từ URL (ép về chuỗi), body thô và `clientInfo(req)`; trả 200 + kết quả. Route **không** parse body: provider tự validate.

### 7.9. `me.schema.ts` + `me.service.ts` + `me.routes.ts`

**`me.schema.ts`**

- **`changePasswordSchema`**: `currentPassword` thành **không bắt buộc** (vẫn 1–128 ký tự nếu có). Schema không biết user có mật khẩu hay chưa, service mới biết. `newPassword` và điều kiện "mật khẩu mới khác mật khẩu cũ" giữ nguyên.
- **`deleteAccountSchema`**: `password` cũng thành không bắt buộc.

**`me.service.ts`**

- **`MeDeps`** (export, `interface`): có `providers`. `MeService` thêm constructor nhận `deps: MeDeps` (phase 1 chưa có constructor).
- Helper cấp module **`isUniqueViolation`**: giống bên `auth.service.ts` (lỗi có `code` `23505`), định nghĩa lại ở đây cho `linkProvider`.
- **`getUser`** (private) giữ nguyên từ phase 1 (`404 USER_NOT_FOUND`), vẫn được `getProfile`, `changePassword`, `deleteAccount` dùng. `updateProfile`, `listSessions`, `revokeSession`, `revokeOtherSessions` không đổi.

**`getProfile`** (sửa)

- **Trả về:** các field của `toPublicUser` (giờ có `hasPassword`) cộng thêm `identities`: mảng `{ provider, email, linkedAt }` (`linkedAt` lấy từ `created_at`).
- **Làm thế nào:** `getUser`, rồi `identitiesRepo.listForUser`, ghép lại.

**`changePassword`** (sửa)

- **Lỗi:** `404 USER_NOT_FOUND`, `401 WRONG_PASSWORD`.
- **Làm thế nào:**
  1. `getUser`.
  2. User **có** mật khẩu: thiếu `currentPassword` hoặc `verifyPassword` sai → `401 WRONG_PASSWORD`.
  3. User **không có** mật khẩu: bỏ qua kiểm tra, tức là **đặt mật khẩu lần đầu**.
  4. Như phase 1: băm mật khẩu mới, trong `withTransaction` gọi `updatePassword` + `revokeAllForUser` (chừa phiên hiện tại).

**`deleteAccount`** (sửa): `getUser`; user có mật khẩu thì thiếu hoặc sai `password` → `401 WRONG_PASSWORD`; không có mật khẩu thì bỏ qua; rồi `usersRepo.delete`.

**`linkProvider`** (mới)

- **Nhận:** `userId`, `providerName` (chuỗi từ URL), `body` thô.
- **Trả về:** profile như `getProfile`.
- **Lỗi:** `404 UNKNOWN_PROVIDER`, `401 INVALID_PROVIDER_TOKEN`, `409 IDENTITY_IN_USE`, `409 PROVIDER_ALREADY_LINKED`.
- **Làm thế nào** (không dùng transaction):
  1. `findProvider` + `authenticate(body)` → `profile`.
  2. `identitiesRepo.find` theo `(provider, providerUserId)` → `owner`.
  3. `owner` thuộc chính `userId` → trả `getProfile` luôn (đã liên kết rồi, không làm gì).
  4. `owner` thuộc user khác → `409 IDENTITY_IN_USE`.
  5. `identitiesRepo.create` với `userId`, `provider`, `providerUserId`, `email` của profile.
  6. Nếu bước 5 lỗi:
     - không phải `isUniqueViolation` → ném lại;
     - là lỗi UNIQUE → gọi lại `identitiesRepo.find` để xem tài khoản này giờ thuộc ai:
       - thuộc chính user → trả `getProfile` (một request song song vừa liên kết xong);
       - thuộc user khác → `409 IDENTITY_IN_USE` (user khác vừa giành trước);
       - không thuộc ai → `409 PROVIDER_ALREADY_LINKED` (dính UNIQUE `(user_id, provider)`: user đã liên kết một tài khoản **khác** cùng provider).
  7. Trả `getProfile`.
- **Vì sao phải `find` lại sau lỗi UNIQUE?** Bảng có 2 ràng buộc UNIQUE, lỗi `23505` không nói rõ dính cái nào. Kiểm tra ở bước 2–4 chưa đủ vì request khác có thể chen vào giữa bước 2 và bước 5.

**`unlinkProvider`** (mới)

- **Nhận:** `userId`, `provider` (`ProviderName`, đã validate ở route).
- **Trả về:** không trả gì.
- **Lỗi:** `404 USER_NOT_FOUND`, `404 IDENTITY_NOT_FOUND`, `400 LAST_LOGIN_METHOD`.
- **Làm thế nào** (cả hàm trong `withTransaction`):
  1. Đọc user bằng `tx.query` có `FOR UPDATE` (khoá dòng user). Không có → `404 USER_NOT_FOUND`.
  2. `identitiesRepo.listForUser(userId, tx)`. Không có identity nào của `provider` → `404 IDENTITY_NOT_FOUND`.
  3. Đếm số cách đăng nhập = số identity + 1 nếu user có mật khẩu. Còn ≤ 1 cách → `400 LAST_LOGIN_METHOD`.
  4. `identitiesRepo.delete(userId, provider, tx)`.

**Vì sao `unlinkProvider` cần `FOR UPDATE`?** User có Google + Zalo, gửi 2 request huỷ liên kết cùng lúc. Không khoá thì cả 2 đều đếm được "2 cách", cả 2 cùng xoá, và user không còn cách nào để đăng nhập.

**`me.routes.ts`**: thêm const cấp module **`providerParam`** (cạnh `idParam`): schema zod cho `:provider`, chỉ nhận `"google"` hoặc `"zalo"`.

| Route | Validate `:provider` | Gọi | Trả |
| --- | --- | --- | --- |
| `POST /identities/:provider` | `findProvider` lo (tên lấy thẳng từ URL) | `linkProvider` với body thô | 200 + profile (như `GET /me`) |
| `DELETE /identities/:provider` | `providerParam` | `unlinkProvider` | 204 |

### 7.10. `app.ts`

- `AppDeps` thêm `providers` (cạnh `mailer`, `authRateLimitMax` từ phase 1).
- **`defaultProviders`** (hàm cấp module, không export): `GOOGLE_CLIENT_IDS` có phần tử thì tạo `GoogleProvider` với danh sách đó; không có thì trả mảng rỗng.
- `createApp`: `providers` lấy từ `overrides` nếu có, không thì `defaultProviders()`.
- `AuthService` nhận `deps` như cũ (giờ có `providers`); `MeService` giờ cũng nhận `deps` (phase 1 tạo không tham số).

**Cạm bẫy:**

- **Tin `email` từ client.** Server chỉ được tin những gì đọc ra từ ID token **sau khi đã verify**. Client gửi `{ idToken, email }` thì bỏ qua `email`.
- Quên `audience` → nhận cả token cấp cho app khác.
- Gộp theo email khi `email_verified` không phải `true` → bị chiếm tài khoản.
- Gộp vào tài khoản chưa xác minh email mà không xoá mật khẩu → bị chiếm tài khoản (trường hợp 4).
- Gộp theo email mà gọi thẳng `identitiesRepo.create` thay vì `attachIdentity` → user đã có tài khoản Google khác thì dính UNIQUE, bị chạy lại rồi thành 500. Kiểm tra `PROVIDER_ALREADY_LINKED` phải nằm **trong** transaction, để các bước xoá mật khẩu / thu hồi phiên trước đó được rollback.
- `linkProvider` coi mọi lỗi UNIQUE là `PROVIDER_ALREADY_LINKED` → báo sai khi thật ra là request song song (nên trả thành công) hoặc tài khoản vừa bị user khác giành (`IDENTITY_IN_USE`).
- **Google chặn đăng nhập trong webview nhúng** (lỗi `disallowed_useragent`). Nút Google có thể **không chạy được bên trong Zalo Mini App**. Trong mini-app dùng Zalo (phase 4) hoặc SĐT (phase 3). Google dành cho web.
- `verifyIdToken` cần mạng để tải khoá công khai lần đầu. Server không ra được internet thì mọi lần đăng nhập Google đều 401.

**Test:**

- `tests/helpers.ts`: thêm class **`FakeProvider`** (implement `IdentityProvider`).
  - Constructor nhận `name` (`ProviderName`).
  - `profiles`: một `Map` từ token (chuỗi) sang profile chưa có `provider`; test tự `set` trước.
  - `authenticate`: lấy `idToken` trong body làm key; không có trong `profiles` → `401 INVALID_PROVIDER_TOKEN`; có → trả profile kèm `provider` là `name`.
  - `testApp` tạo thêm một `FakeProvider` tên `"google"`, truyền vào `createApp` qua `providers` (vẫn cho `overrides` ghi đè), trả thêm `google` cạnh `app`, `mailer`.
- `tests/google-provider.test.ts` (unit, không cần DB, `verifyIdToken` giả):
  - Payload Google đổi đúng sang `ExternalProfile` (email chữ thường); `verifyIdToken` được gọi với đúng `audience`.
  - `verifyIdToken` ném lỗi → 401; body thiếu `idToken` → lỗi là `ZodError`.
- `tests/google.test.ts`:
  - Lần đầu → `isNewUser: true`, `emailVerified: true`, `hasPassword: false`, có `identities`.
  - Lần sau → cùng user.
  - 2 request lần đầu chạy song song → vẫn chỉ 1 user trong DB.
  - Token sai → 401; `/social/facebook` → 404 `UNKNOWN_PROVIDER`.
  - Google chưa xác minh email → 400 `EMAIL_NOT_VERIFIED` (từ bước 8 sửa thành: tạo user không có email).
  - Gộp vào user email đã xác minh → cùng id, mật khẩu cũ vẫn đăng nhập được.
  - Gộp vào user email chưa xác minh → `hasPassword: false`, mật khẩu của kẻ gian → 401, refresh token của kẻ gian → 401.
  - User đăng ký email + mật khẩu (chưa xác minh), liên kết Google A, rồi đăng nhập bằng Google B (khác `sub`, email đã xác minh trùng email user) → 409 `PROVIDER_ALREADY_LINKED`; mật khẩu cũ vẫn đăng nhập được (đã rollback).
  - User chỉ có Google:
    - đăng nhập bằng mật khẩu → 401;
    - `PUT /me/password { newPassword }` → 204, sau đó đăng nhập bằng mật khẩu được;
    - xoá tài khoản không cần mật khẩu.
  - Liên kết Google vào user email (email Google khác cũng được) → sau đó đăng nhập Google ra đúng user email.
  - Google đã thuộc user khác → 409 `IDENTITY_IN_USE`.
  - Huỷ cách duy nhất → `LAST_LOGIN_METHOD`; đặt mật khẩu xong thì huỷ được.

**Thử với Google thật:** điền `GOOGLE_CLIENT_IDS`, làm 1 trang HTML theo mẫu client ở trên (origin `http://localhost:5173` phải nằm trong Authorized JavaScript origins), bấm đăng nhập rồi xem response.

---

# PHẦN 2. CODE ĐÁP ÁN

Chỉ liệt kê file **mới hoặc có sửa**, nội dung là **cả file** tại cuối bước. Test được thu gọn, bấm để mở.

<a id="p2-b7"></a>

## Bước 7. Đăng nhập Google

Thứ tự viết: `.env.example` → `src/config/env.ts` → `migrations/003_auth_identities.sql` → `src/modules/users/users.repo.ts` → `src/modules/auth/providers/identity-provider.ts` → `src/modules/auth/providers/google.provider.ts` → `src/modules/auth/identities.repo.ts` → `src/modules/auth/auth.service.ts` → `src/modules/auth/auth.routes.ts` → `src/modules/me/me.schema.ts` → `src/modules/me/me.service.ts` → `src/modules/me/me.routes.ts` → `src/app.ts`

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
```

**`src/config/env.ts`**

```ts
import { z } from "zod";

// "true"/"false" trong env là chuỗi; z.coerce.boolean() biến "false" thành true -> phải tự đổi.
const bool = z.enum(["true", "false"]).transform((v) => v === "true");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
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
  GOOGLE_CLIENT_IDS: z
    .string()
    .default("")
    .transform((v) =>
      v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment variables:", z.prettifyError(parsed.error));
  process.exit(1);
}

export const env = parsed.data;
```

**`migrations/003_auth_identities.sql`**

```sql
-- Đăng nhập bằng Google/Zalo thì có thể không có mật khẩu.
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;

-- 1 dòng = 1 tài khoản bên ngoài (Google, Zalo...) gắn với 1 user của mình.
CREATE TABLE auth_identities (
  id                BIGSERIAL PRIMARY KEY,
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider          TEXT NOT NULL,                 -- 'google', 'zalo'
  provider_user_id  TEXT NOT NULL,                 -- Google: "sub"; Zalo: id theo app
  email             TEXT,                          -- email bên provider lúc liên kết (để hiển thị)
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_user_id),             -- 1 tài khoản Google chỉ thuộc 1 user
  UNIQUE (user_id, provider)                       -- 1 user chỉ liên kết 1 tài khoản Google
);
```

**`src/modules/users/users.repo.ts`**

```ts
import { type Db, pool } from "@/db/pool";

export type Role = "user" | "admin";

export interface UserRow {
  id: string;
  email: string;
  email_verified_at: Date | null;
  password_hash: string | null; // null = chỉ đăng nhập bằng Google/Zalo...
  name: string;
  avatar_url: string | null;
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

  async create(
    input: {
      email: string;
      passwordHash: string | null;
      name: string;
      avatarUrl?: string;
      emailVerified?: boolean; // true khi provider đã xác minh email (Google)
    },
    db: Db = pool,
  ): Promise<UserRow> {
    const { rows } = await db.query<UserRow>(
      `INSERT INTO users (email, password_hash, name, avatar_url, email_verified_at)
       VALUES ($1, $2, $3, $4, CASE WHEN $5::boolean THEN now() END)
       RETURNING *`,
      [
        input.email,
        input.passwordHash,
        input.name,
        input.avatarUrl ?? null,
        input.emailVerified ?? false,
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
      "($1::text IS NULL OR strpos(lower(email), lower($1)) > 0 OR strpos(lower(name), lower($1)) > 0)";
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

**`src/modules/auth/providers/identity-provider.ts`**

```ts
import { NotFoundError } from "@/errors";

export type ProviderName = "google" | "zalo";

/** Thông tin chuẩn hoá mà mọi provider trả về, dù gốc là Google hay Zalo. */
export interface ExternalProfile {
  provider: ProviderName;
  providerUserId: string; // id ổn định của user bên provider
  email?: string; // chữ thường
  emailVerified: boolean; // provider xác nhận email thuộc về user này
  name?: string;
  avatarUrl?: string;
}

/**
 * Mỗi cách đăng nhập bên ngoài là 1 class implement interface này.
 * Nhận body thô từ client, tự validate, gọi provider để xác minh, trả profile chuẩn.
 * Token sai / hết hạn -> ném UnauthorizedError.
 */
export interface IdentityProvider {
  readonly name: ProviderName;
  authenticate(body: unknown): Promise<ExternalProfile>;
}

export function findProvider(providers: IdentityProvider[], name: string): IdentityProvider {
  const p = providers.find((x) => x.name === name);
  // Provider chưa cấu hình (vd thiếu GOOGLE_CLIENT_IDS) cũng coi như không tồn tại.
  if (!p) throw new NotFoundError(`Login provider "${name}" is not available`, "UNKNOWN_PROVIDER");
  return p;
}
```

**`src/modules/auth/providers/google.provider.ts`**

```ts
import { OAuth2Client, type TokenPayload } from "google-auth-library";
import { z } from "zod";
import { UnauthorizedError } from "@/errors";
import type { ExternalProfile, IdentityProvider } from "./identity-provider";

const Body = z.object({ idToken: z.string().min(1).max(4096) });

/** Phần của OAuth2Client mà mình dùng. Test truyền bản giả. */
export interface GoogleTokenVerifier {
  verifyIdToken(opts: {
    idToken: string;
    audience: string[];
  }): Promise<{ getPayload(): TokenPayload | undefined }>;
}

/**
 * Client (web/app) đăng nhập Google, nhận `id_token` (một JWT do Google ký) rồi gửi lên đây.
 * verifyIdToken kiểm tra: chữ ký (khoá công khai của Google, tự tải + cache),
 * `aud` thuộc client ID của mình, `iss` là accounts.google.com, `exp` còn hạn.
 */
export class GoogleProvider implements IdentityProvider {
  readonly name = "google";

  constructor(
    private readonly clientIds: string[],
    private readonly client: GoogleTokenVerifier = new OAuth2Client(),
  ) {}

  async authenticate(body: unknown): Promise<ExternalProfile> {
    const { idToken } = Body.parse(body);
    let payload: TokenPayload | undefined;
    try {
      payload = (
        await this.client.verifyIdToken({ idToken, audience: this.clientIds })
      ).getPayload();
    } catch {
      throw new UnauthorizedError("Invalid Google token", "INVALID_PROVIDER_TOKEN");
    }
    if (!payload?.sub)
      throw new UnauthorizedError("Invalid Google token", "INVALID_PROVIDER_TOKEN");
    return {
      provider: "google",
      providerUserId: payload.sub, // dùng sub, KHÔNG dùng email làm id (email có thể đổi)
      email: payload.email?.toLowerCase(),
      emailVerified: payload.email_verified === true,
      name: payload.name,
      avatarUrl: payload.picture,
    };
  }
}
```

**`src/modules/auth/identities.repo.ts`**

```ts
import { type Db, pool } from "@/db/pool";
import type { ProviderName } from "./providers/identity-provider";

export interface IdentityRow {
  id: string;
  user_id: string;
  provider: ProviderName;
  provider_user_id: string;
  email: string | null;
  created_at: Date;
  last_login_at: Date;
}

export const identitiesRepo = {
  /** Tìm theo tài khoản bên ngoài, đồng thời cập nhật last_login_at. */
  async touch(provider: ProviderName, providerUserId: string, db: Db = pool) {
    const { rows } = await db.query<IdentityRow>(
      `UPDATE auth_identities SET last_login_at = now()
        WHERE provider = $1 AND provider_user_id = $2
       RETURNING *`,
      [provider, providerUserId],
    );
    return rows[0];
  },

  async find(provider: ProviderName, providerUserId: string, db: Db = pool) {
    const { rows } = await db.query<IdentityRow>(
      "SELECT * FROM auth_identities WHERE provider = $1 AND provider_user_id = $2",
      [provider, providerUserId],
    );
    return rows[0];
  },

  async create(
    input: { userId: string; provider: ProviderName; providerUserId: string; email?: string },
    db: Db = pool,
  ): Promise<void> {
    await db.query(
      `INSERT INTO auth_identities (user_id, provider, provider_user_id, email)
       VALUES ($1, $2, $3, $4)`,
      [input.userId, input.provider, input.providerUserId, input.email ?? null],
    );
  },

  async listForUser(userId: string, db: Db = pool): Promise<IdentityRow[]> {
    const { rows } = await db.query<IdentityRow>(
      "SELECT * FROM auth_identities WHERE user_id = $1 ORDER BY created_at",
      [userId],
    );
    return rows;
  },

  async delete(userId: string, provider: ProviderName, db: Db = pool): Promise<boolean> {
    const { rowCount } = await db.query(
      "DELETE FROM auth_identities WHERE user_id = $1 AND provider = $2",
      [userId, provider],
    );
    return rowCount === 1;
  },
};
```

**`src/modules/auth/auth.service.ts`**

```ts
import { logger } from "@/config/logger";
import { type Db, withTransaction } from "@/db/pool";
import { BadRequestError, ConflictError, TooManyRequestsError, UnauthorizedError } from "@/errors";
import { randomToken, sha256 } from "@/lib/crypto";
import type { Mailer, MailMessage } from "@/lib/mailer";
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword } from "@/lib/password";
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
    if (!p.email || !p.emailVerified) {
      throw new BadRequestError("Provider account has no verified email", "EMAIL_NOT_VERIFIED");
    }

    const existing = await usersRepo.findByEmail(p.email, tx);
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

    const user = await usersRepo.create(
      {
        email: p.email,
        passwordHash: null,
        name: p.name?.trim() || p.email.split("@")[0] || "User",
        avatarUrl: p.avatarUrl,
        emailVerified: true,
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

  // ---------- Xác minh email ----------

  async verifyEmail(token: string) {
    const userId = await userTokensRepo.consume(sha256(token), "verify_email");
    if (!userId) throw new BadRequestError("Invalid or expired link", "INVALID_TOKEN");
    await usersRepo.markEmailVerified(userId);
  }

  async resendVerification(userId: string) {
    const user = await usersRepo.findById(userId);
    if (!user) throw new UnauthorizedError();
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
    this.sendInBackground(verifyEmailMessage(user.email, user.name, token));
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
    this.sendInBackground(resetPasswordMessage(user.email, user.name, token));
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

**`src/modules/me/me.schema.ts`**

```ts
import { z } from "zod";
import { passwordSchema } from "@/modules/auth/auth.schema";

export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    // Chỉ nhận http(s), chặn "javascript:..." hay "data:...". null = xoá ảnh.
    avatarUrl: z
      .url({ protocol: /^https?$/ })
      .max(500)
      .nullable()
      .optional(),
  })
  .refine((v) => v.name !== undefined || v.avatarUrl !== undefined, {
    message: "Provide at least one field",
  });

// currentPassword không bắt buộc ở schema: user đăng nhập bằng Google chưa có mật khẩu
// thì gọi route này để ĐẶT mật khẩu lần đầu. Service mới biết user có mật khẩu hay chưa.
export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(128).optional(),
    newPassword: passwordSchema,
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ["newPassword"],
    message: "New password must be different from the current one",
  });

export const deleteAccountSchema = z.object({
  password: z.string().min(1).max(128).optional(),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;
```

**`src/modules/me/me.service.ts`**

```ts
import { withTransaction } from "@/db/pool";
import { BadRequestError, ConflictError, NotFoundError, UnauthorizedError } from "@/errors";
import { hashPassword, verifyPassword } from "@/lib/password";
import { identitiesRepo } from "@/modules/auth/identities.repo";
import {
  findProvider,
  type IdentityProvider,
  type ProviderName,
} from "@/modules/auth/providers/identity-provider";
import { sessionsRepo } from "@/modules/auth/sessions.repo";
import { toPublicUser, type UserRow, usersRepo } from "@/modules/users/users.repo";
import type { ChangePasswordInput, DeleteAccountInput, UpdateProfileInput } from "./me.schema";

export interface MeDeps {
  providers: IdentityProvider[];
}

const isUniqueViolation = (err: unknown) => (err as { code?: string }).code === "23505";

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
      const methods = identities.length + (user.password_hash ? 1 : 0);
      if (methods <= 1) {
        throw new BadRequestError("Cannot remove your only sign-in method", "LAST_LOGIN_METHOD");
      }
      await identitiesRepo.delete(userId, provider, tx);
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
import { changePasswordSchema, deleteAccountSchema, updateProfileSchema } from "./me.schema";
import type { MeService } from "./me.service";

const idParam = z.object({ id: z.uuid() });
const providerParam = z.object({ provider: z.enum(["google", "zalo"]) });

export function meRouter(service: MeService) {
  const r = Router();
  r.use(requireAuth); // mọi route /me đều cần đăng nhập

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

/** Những thứ gọi ra bên ngoài hoặc cần chỉnh khi test. */
export interface AppDeps {
  mailer: Mailer;
  authRateLimitMax: number;
  providers: IdentityProvider[];
}

/** Provider nào có cấu hình trong env thì bật. */
function defaultProviders(): IdentityProvider[] {
  const list: IdentityProvider[] = [];
  if (env.GOOGLE_CLIENT_IDS.length > 0) list.push(new GoogleProvider(env.GOOGLE_CLIENT_IDS));
  return list;
}

export function createApp(overrides: Partial<AppDeps> = {}) {
  const deps: AppDeps = {
    mailer: overrides.mailer ?? new SmtpMailer(),
    authRateLimitMax: overrides.authRateLimitMax ?? env.AUTH_RATE_LIMIT_MAX,
    providers: overrides.providers ?? defaultProviders(),
  };

  const app = express();
  app.disable("x-powered-by");
  // Đứng sau Caddy: req.ip phải lấy từ X-Forwarded-For, không thì mọi request cùng 1 IP.
  app.set("trust proxy", env.TRUST_PROXY);
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN === "*" ? true : env.CORS_ORIGIN.split(",") }));
  app.use(express.json({ limit: "10kb" }));

  app.use(healthRouter);
  app.use("/api/auth", authRouter(new AuthService(deps), { rateLimitMax: deps.authRateLimitMax }));
  app.use("/api/me", meRouter(new MeService(deps)));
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

export function testApp(overrides: Partial<AppDeps> = {}) {
  const mailer = new FakeMailer();
  const google = new FakeProvider("google");
  const app = createApp({ mailer, providers: [google], ...overrides });
  return { app, mailer, google };
}

/** Xoá sạch dữ liệu giữa các test. CASCADE xoá luôn bảng con. */
export async function resetDb() {
  await pool.query("TRUNCATE users CASCADE");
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

<details><summary><code>tests/google-provider.test.ts</code></summary>

```ts
import type { TokenPayload } from "google-auth-library";
import { describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import { GoogleProvider, type GoogleTokenVerifier } from "@/modules/auth/providers/google.provider";

const verifier = (payload: Partial<TokenPayload> | Error): GoogleTokenVerifier => ({
  verifyIdToken: vi.fn(async () => {
    if (payload instanceof Error) throw payload;
    return { getPayload: () => payload as TokenPayload };
  }),
});

describe("GoogleProvider", () => {
  it("đổi payload Google -> ExternalProfile, truyền đúng audience", async () => {
    const v = verifier({
      sub: "123",
      email: "An@Gmail.com",
      email_verified: true,
      name: "An",
      picture: "https://x/p",
    });
    const p = new GoogleProvider(["web-id", "android-id"], v);
    expect(await p.authenticate({ idToken: "t" })).toEqual({
      provider: "google",
      providerUserId: "123",
      email: "an@gmail.com",
      emailVerified: true,
      name: "An",
      avatarUrl: "https://x/p",
    });
    expect(v.verifyIdToken).toHaveBeenCalledWith({
      idToken: "t",
      audience: ["web-id", "android-id"],
    });
  });

  it("verify lỗi (sai chữ ký, hết hạn, sai aud) -> 401", async () => {
    const p = new GoogleProvider(["web-id"], verifier(new Error("Wrong recipient")));
    await expect(p.authenticate({ idToken: "t" })).rejects.toMatchObject({ statusCode: 401 });
  });

  it("body thiếu idToken -> ZodError", async () => {
    const p = new GoogleProvider(["web-id"], verifier({ sub: "1" }));
    await expect(p.authenticate({})).rejects.toBeInstanceOf(ZodError);
  });
});
```

</details>

<details><summary><code>tests/google.test.ts</code></summary>

```ts
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { migrate } from "@/db/migrate";
import { pool } from "@/db/pool";
import { registerUser, resetDb, testApp } from "./helpers";

const { app, google, mailer } = testApp();
beforeAll(() => migrate());
beforeEach(async () => {
  await resetDb();
  google.profiles.clear();
  google.profiles.set("tok-an", {
    providerUserId: "g-an",
    email: "an@gmail.com",
    emailVerified: true,
    name: "An Nguyễn",
    avatarUrl: "https://lh3.googleusercontent.com/an",
  });
});
afterAll(() => pool.end());

const googleLogin = (idToken: string) =>
  request(app).post("/api/auth/social/google").send({ idToken });
const login = (email: string, password: string) =>
  request(app).post("/api/auth/login").send({ email, password });

describe("đăng nhập Google", () => {
  it("lần đầu: tạo user mới, email đã xác minh, không có mật khẩu", async () => {
    const res = await googleLogin("tok-an");
    expect(res.status).toBe(200);
    expect(res.body.isNewUser).toBe(true);
    expect(res.body.user).toMatchObject({
      email: "an@gmail.com",
      emailVerified: true,
      hasPassword: false,
      name: "An Nguyễn",
      avatarUrl: "https://lh3.googleusercontent.com/an",
    });
    const me = await request(app)
      .get("/api/me")
      .set("Authorization", `Bearer ${res.body.tokens.accessToken}`);
    expect(me.body.identities).toEqual([
      { provider: "google", email: "an@gmail.com", linkedAt: expect.any(String) },
    ]);
  });

  it("lần sau: cùng user", async () => {
    const first = await googleLogin("tok-an");
    const second = await googleLogin("tok-an");
    expect(second.body.isNewUser).toBe(false);
    expect(second.body.user.id).toBe(first.body.user.id);
  });

  it("2 request lần đầu chạy song song -> vẫn chỉ 1 user", async () => {
    const [a, b] = await Promise.all([googleLogin("tok-an"), googleLogin("tok-an")]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.body.user.id).toBe(b.body.user.id);
    const { rows } = await pool.query("SELECT count(*)::int AS n FROM users");
    expect(rows[0].n).toBe(1);
  });

  it("token sai -> 401; provider lạ -> 404", async () => {
    expect((await googleLogin("rac")).status).toBe(401);
    const res = await request(app).post("/api/auth/social/facebook").send({});
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("UNKNOWN_PROVIDER");
  });

  it("Google không xác minh email -> 400 EMAIL_NOT_VERIFIED", async () => {
    google.profiles.set("tok-unverified", {
      providerUserId: "g-x",
      email: "x@corp.com",
      emailVerified: false,
    });
    const res = await googleLogin("tok-unverified");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("EMAIL_NOT_VERIFIED");
  });
});

describe("gộp với tài khoản email có sẵn", () => {
  it("email ĐÃ xác minh: gộp vào user cũ, mật khẩu cũ vẫn dùng được", async () => {
    const u = await registerUser(app, { email: "an@gmail.com" });
    await request(app)
      .post("/api/auth/email/verify")
      .send({ token: mailer.lastToken(u.email) });
    const res = await googleLogin("tok-an");
    expect(res.body.isNewUser).toBe(false);
    expect(res.body.user.id).toBe(u.user.id);
    expect((await login(u.email, u.password)).status).toBe(200);
  });

  it("email CHƯA xác minh: gộp, nhưng xoá mật khẩu + đá mọi phiên (chống chiếm tài khoản)", async () => {
    const attacker = await registerUser(app, { email: "an@gmail.com", password: "attacker-pass" });
    const res = await googleLogin("tok-an");
    expect(res.body.user.id).toBe(attacker.user.id);
    expect(res.body.user).toMatchObject({ emailVerified: true, hasPassword: false });
    expect((await login("an@gmail.com", "attacker-pass")).status).toBe(401);
    const refresh = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: attacker.tokens.refreshToken });
    expect(refresh.status).toBe(401);
  });

  it("user đã liên kết 1 tài khoản Google khác -> 409 PROVIDER_ALREADY_LINKED, không đổi gì", async () => {
    // Email chưa xác minh: nếu không rollback thì mật khẩu đã bị xoá.
    const u = await registerUser(app, { email: "an@gmail.com" });
    google.profiles.set("tok-other", {
      providerUserId: "g-other",
      email: "an.other@gmail.com",
      emailVerified: true,
    });
    const linked = await request(app)
      .post("/api/me/identities/google")
      .set("Authorization", u.bearer)
      .send({ idToken: "tok-other" });
    expect(linked.status).toBe(200);

    // Tài khoản Google B (sub khác) mang đúng email của user.
    const res = await googleLogin("tok-an");
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("PROVIDER_ALREADY_LINKED");
    expect((await login(u.email, u.password)).status).toBe(200);
  });
});

describe("user chỉ có Google", () => {
  it("login email+mật khẩu -> 401; đặt mật khẩu lần đầu không cần currentPassword", async () => {
    const g = await googleLogin("tok-an");
    const bearer = `Bearer ${g.body.tokens.accessToken}`;
    expect((await login("an@gmail.com", "whatever-123")).status).toBe(401);
    const set = await request(app)
      .put("/api/me/password")
      .set("Authorization", bearer)
      .send({ newPassword: "my-new-pass" });
    expect(set.status).toBe(204);
    expect((await login("an@gmail.com", "my-new-pass")).status).toBe(200);
  });

  it("xoá tài khoản không cần mật khẩu", async () => {
    const g = await googleLogin("tok-an");
    const res = await request(app)
      .delete("/api/me")
      .set("Authorization", `Bearer ${g.body.tokens.accessToken}`)
      .send({});
    expect(res.status).toBe(204);
  });
});

describe("liên kết / huỷ liên kết", () => {
  it("đang đăng nhập bằng email -> liên kết Google (email Google khác cũng được)", async () => {
    const u = await registerUser(app, { email: "an@work.com" });
    const res = await request(app)
      .post("/api/me/identities/google")
      .set("Authorization", u.bearer)
      .send({ idToken: "tok-an" });
    expect(res.status).toBe(200);
    expect(res.body.identities[0].provider).toBe("google");
    expect((await googleLogin("tok-an")).body.user.id).toBe(u.user.id);
  });

  it("Google đã thuộc user khác -> 409 IDENTITY_IN_USE", async () => {
    await googleLogin("tok-an");
    const u = await registerUser(app);
    const res = await request(app)
      .post("/api/me/identities/google")
      .set("Authorization", u.bearer)
      .send({ idToken: "tok-an" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("IDENTITY_IN_USE");
  });

  it("không huỷ được cách đăng nhập duy nhất; có mật khẩu rồi thì huỷ được", async () => {
    const g = await googleLogin("tok-an");
    const bearer = `Bearer ${g.body.tokens.accessToken}`;
    const blocked = await request(app)
      .delete("/api/me/identities/google")
      .set("Authorization", bearer);
    expect(blocked.body.error.code).toBe("LAST_LOGIN_METHOD");
    await request(app)
      .put("/api/me/password")
      .set("Authorization", bearer)
      .send({ newPassword: "my-new-pass" });
    const ok = await request(app).delete("/api/me/identities/google").set("Authorization", bearer);
    expect(ok.status).toBe(204);
  });
});
```

</details>

[← Phase 1](01-SETUP-EMAIL-PASSWORD.md) · [Phase 3: SĐT + OTP →](03-PHONE-OTP-ZNS.md)
