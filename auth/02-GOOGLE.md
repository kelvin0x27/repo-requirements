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

Phần này **không có code đáp án**, chỉ mô tả. Mỗi file mở đầu bằng **File này để làm gì**. Mỗi hàm ghi `tên(tham số) → kiểu trả về`, rồi **Để làm gì** (dùng ở route / thao tác nào của user) và **Làm thế nào** (từng bước, gọi hàm nào). Bí quá thì mở [Phần 2](#p2-b7).

**Quy ước code:** mọi hàm viết dạng arrow function (`const f = () => {}`, method trong object `f: () => {}`, method trong class `f = () => {}`); giá trị chuỗi dùng ở nhiều chỗ khai báo bằng `enum` (mã lỗi `ErrorCode`, `Role`, `TokenPurpose`, `ProviderName`...).

**Thuật ngữ của phase này:**

- **Provider:** bên thứ ba xác nhận "người này là ai" thay cho mình: Google (phase này), Zalo (phase 4). Mình không giữ mật khẩu Google của user, chỉ tin vào kết quả Google trả.
- **ID token:** 1 chuỗi JWT do **Google ký**, chứa thông tin user: `sub` (id của user bên Google, không bao giờ đổi), `email`, `email_verified`, `name`, `picture`. Web lấy chuỗi này sau khi user bấm nút "Đăng nhập với Google", rồi gửi lên server mình.
- **Verify ID token:** server kiểm tra chữ ký của Google (bằng khoá công khai Google công bố), hạn dùng, và token có đúng là cấp cho app của mình không. Đúng hết thì mới tin nội dung bên trong.
- **Identity:** 1 dòng trong bảng `auth_identities` = "tài khoản Google `sub` này thuộc user nào của mình". 1 user có thể có mật khẩu + Google + Zalo, tức nhiều cách đăng nhập.
- **Gộp tài khoản:** user đã đăng ký `an@gmail.com` bằng mật khẩu, sau đó bấm "Đăng nhập với Google" bằng đúng `an@gmail.com` → vào **cùng** tài khoản cũ, không tạo tài khoản thứ 2.

## Chuẩn bị bên Google (làm một lần, bằng tay)

**Để làm gì:** lấy **Client ID**: mã định danh app của mình bên Google. Nút đăng nhập Google trên web cần nó, server cũng cần nó để kiểm tra token có phải cấp cho app mình không.

1. Vào Google Cloud Console, tạo (hoặc chọn) project.
2. **APIs & Services → OAuth consent screen**: điền tên app, email hỗ trợ, logo (màn hình user thấy khi bấm đăng nhập). Chọn loại **External**.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - **Web application**:
     - **Authorized JavaScript origins**: thêm `http://localhost:5173` (dev) và domain web thật. Trang web ở domain khác bấm nút Google sẽ bị Google từ chối.
     - Không cần redirect URI, vì mình dùng ID token chứ không dùng redirect.
   - App Android / iOS (nếu có) thì tạo thêm client ID riêng cho từng nền tảng.
4. Copy **mọi Client ID** vào `GOOGLE_CLIENT_IDS` trong `.env`, cách nhau bằng dấu phẩy. **Không cần Client Secret**: kiểm tra ID token chỉ cần khoá công khai của Google.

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

Tức là: user bấm nút Google trên web → Google mở popup, user chọn tài khoản → web nhận `idToken` → web gọi `POST /api/auth/social/google { "idToken": "eyJhbGciOi..." }` → server verify, tìm hoặc tạo user, trả `{ user, tokens, isNewUser }` giống hệt login bằng mật khẩu (thêm `isNewUser`: `true` = vừa tạo tài khoản, web có thể hiện màn chào mừng).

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

`credential` chính là `idToken`.

## Gộp tài khoản

Đây là phần quan trọng nhất của phase này. Khi có người đăng nhập Google, server xử lý theo thứ tự (gặp trường hợp nào thì dừng ở đó):

| # | Tình huống | Xử lý |
| --- | --- | --- |
| 1 | `(google, sub)` đã có trong `auth_identities` (đã từng đăng nhập Google) | Trả user đó (`isNewUser: false`). Cập nhật `last_login_at` |
| 2 | Profile **không có email**, hoặc Google **không** xác nhận email (`emailVerified !== true`) | Bước 7: trả `400 EMAIL_NOT_VERIFIED`. Từ bước 8 (khi `users.email` được NULL): tạo user mới **không có email**, không gộp. Chỉ xét sau (1), nên identity đã liên kết vẫn đăng nhập được |
| 3 | Có user cùng email, user đó **đã** xác minh email | Liên kết Google vào user đó (`attachIdentity`). Mật khẩu cũ vẫn dùng được. `isNewUser: false` |
| 4 | Như (3) nhưng user đó **chưa** xác minh email | **Xoá mật khẩu**, đánh dấu email đã xác minh, **thu hồi mọi phiên**, rồi liên kết (`attachIdentity`). `isNewUser: false` |
| 3b, 4b | Như (3)/(4) nhưng user đó **đã liên kết một tài khoản Google khác** (khác `sub`) | `409 PROVIDER_ALREADY_LINKED`. Lỗi ném trong transaction nên các thay đổi của (4) cũng bị rollback (huỷ hết): mật khẩu, trạng thái email, các phiên giữ nguyên |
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

[→ Code mẫu cả bước](#p2-b7)

**Mục tiêu:** làm xong bước này thì gọi được:

- `POST /api/auth/social/google` với body `{ "idToken": "eyJ..." }` → `200 { user, tokens, isNewUser }`.
- `POST /api/me/identities/google` (đang đăng nhập) với body `{ "idToken": "eyJ..." }` → `200`, trả profile như `GET /api/me`, nay có thêm Google trong `identities`.
- `DELETE /api/me/identities/google` (đang đăng nhập) → `204`. Không cho huỷ nếu đó là cách đăng nhập cuối cùng.
- `GET /api/me` trả thêm `hasPassword` và `identities`:

  ```json
  {
    "id": "3f2c...", "email": "an@gmail.com", "emailVerified": true, "name": "An Nguyễn",
    "avatarUrl": "https://lh3.googleusercontent.com/an", "role": "user",
    "hasPassword": false, "createdAt": "2026-12-07T08:00:00.000Z",
    "identities": [{ "provider": "google", "email": "an@gmail.com", "linkedAt": "2026-12-07T08:00:00.000Z" }]
  }
  ```

- `PUT /api/me/password { "newPassword": "..." }`: user chỉ có Google được **đặt mật khẩu lần đầu**, không cần `currentPassword`.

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

**Các file của bước này và chúng ghép với nhau thế nào:**

```
auth.routes.ts   POST /social/:provider ─→ AuthService.loginWithProvider
me.routes.ts     POST/DELETE /identities/:provider ─→ MeService.linkProvider / unlinkProvider
                          │
                          ▼
identity-provider.ts   findProvider(providers, "google") → IdentityProvider
google.provider.ts     GoogleProvider.authenticate(body) → ExternalProfile (gọi Google verify)
                          │
                          ▼
identities.repo.ts     đọc / ghi bảng auth_identities
users.repo.ts          tạo user không mật khẩu, xoá mật khẩu (trường hợp 4)
app.ts                 tạo GoogleProvider từ env, truyền vào AuthService + MeService
```

### 7.1. env (`.env.example` + `src/config/env.ts`)

**Để làm gì:** server cần danh sách Client ID để kiểm tra ID token có phải cấp cho app mình không.

- `.env.example` thêm dòng `GOOGLE_CLIENT_IDS=` (để trống), kèm comment: client ID OAuth của Google, cách nhau bằng dấu phẩy, bỏ trống = tắt login Google.
- `env.ts`, trong `schema` thêm:

  ```ts
  GOOGLE_CLIENT_IDS: z
    .string()
    .default("")
    .transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean)),
  ```

  Env luôn là chuỗi; `transform` đổi `"web-id, android-id"` thành mảng `["web-id", "android-id"]`. `filter(Boolean)` bỏ phần rỗng, nên để trống thì ra `[]`.
- **Mảng rỗng = tắt login Google:** `app.ts` (7.10) không tạo `GoogleProvider`, route trả `404 UNKNOWN_PROVIDER`.

**`src/errors.ts`: thêm 7 mã vào `export enum ErrorCode`**

- **Để làm gì:** các lỗi mới của phase này (bảng gộp tài khoản, liên kết / huỷ liên kết) cần mã riêng để client `switch`. Mọi mã nằm chung 1 enum đã có từ phase 1, nên code ném lỗi viết `ErrorCode.UNKNOWN_PROVIDER` chứ không gõ chuỗi tay.
- **Làm thế nào:** cuối enum, sau các mã của phase 1, thêm 1 dòng comment `// Phase 2: đăng nhập Google` rồi:

  ```ts
  UNKNOWN_PROVIDER = "UNKNOWN_PROVIDER",
  INVALID_PROVIDER_TOKEN = "INVALID_PROVIDER_TOKEN",
  EMAIL_NOT_VERIFIED = "EMAIL_NOT_VERIFIED",
  PROVIDER_ALREADY_LINKED = "PROVIDER_ALREADY_LINKED",
  IDENTITY_IN_USE = "IDENTITY_IN_USE",
  IDENTITY_NOT_FOUND = "IDENTITY_NOT_FOUND",
  LAST_LOGIN_METHOD = "LAST_LOGIN_METHOD",
  ```

  Value = đúng chuỗi client nhận trong JSON (`{ "error": { "code": "UNKNOWN_PROVIDER" } }`), nên viết giống hệt key.

### 7.2. `migrations/003_auth_identities.sql`

**File này để làm gì:** (1) cho phép user **không có mật khẩu** (người chỉ đăng nhập bằng Google), (2) tạo bảng `auth_identities` ghi "tài khoản Google nào thuộc user nào".

1. `ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;`: bỏ ràng buộc "bắt buộc có mật khẩu". Từ giờ `password_hash` = `NULL` nghĩa là user chưa đặt mật khẩu.
2. `CREATE TABLE auth_identities (...)`, 1 dòng = 1 tài khoản bên ngoài gắn với 1 user của mình:

| Cột | Ý nghĩa |
| --- | --- |
| `id BIGSERIAL PRIMARY KEY` | Số tự tăng |
| `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE` | Thuộc user nào. Xoá user thì xoá luôn identity |
| `provider TEXT NOT NULL` | `'google'`, `'zalo'` |
| `provider_user_id TEXT NOT NULL` | Id của user bên provider. Google: `sub`. Zalo: id theo app |
| `email TEXT` (được NULL) | Email bên provider lúc liên kết. Chỉ để hiển thị ("Đã liên kết với an@gmail.com") |
| `created_at`, `last_login_at` | `TIMESTAMPTZ NOT NULL DEFAULT now()`. `created_at` = lúc liên kết; `last_login_at` = lần cuối đăng nhập bằng cách này |
| `UNIQUE (provider, provider_user_id)` | 1 tài khoản Google chỉ thuộc 1 user |
| `UNIQUE (user_id, provider)` | 1 user chỉ liên kết được 1 tài khoản Google |

Lần chạy `pnpm dev` / `pnpm test` kế tiếp, `migrate()` tự chạy file này.

### 7.3. `users.repo.ts`

**Sửa để làm gì:** user giờ có thể không có mật khẩu, có thể được tạo sẵn ở trạng thái "email đã xác minh" (vì Google đã xác minh), và client cần biết user có mật khẩu chưa.

**`UserRow.password_hash: string | null`** (đổi kiểu: trước là `string`)

- **Để làm gì:** khớp với cột vừa bỏ `NOT NULL` ở 7.2. `null` = user chỉ đăng nhập bằng Google/Zalo.
- **Cảnh báo, chỗ phải sửa theo:** đổi xong, `pnpm typecheck` báo lỗi ở mọi chỗ truyền `user.password_hash` vào `verifyPassword` (hàm này nhận `string`, không nhận `null`):
  - `AuthService.login` → sửa ở 7.7;
  - `MeService.changePassword`, `MeService.deleteAccount` → sửa ở 7.9.

  Lỗi TypeScript này là có chủ đích: nó chỉ ra đúng những chỗ phải xử lý "user không có mật khẩu".

**`export const toPublicUser = (u: UserRow) => ({ ... })`**: thêm `hasPassword: u.password_hash !== null`, đặt sau `role`, trước `createdAt`.

- **Để làm gì:** màn "Tài khoản" ở client hiện nút "Đổi mật khẩu" (có mật khẩu) hay "Đặt mật khẩu" (chưa có). Không trả `password_hash` ra ngoài, chỉ trả true/false.

**`create: async ({ email, passwordHash, name, avatarUrl?, emailVerified? }, db = pool)` → `Promise<UserRow>`** (sửa)

- **Để làm gì:** tạo user mới từ Google (trường hợp 5): không mật khẩu, có avatar, email đã xác minh sẵn. `register` vẫn gọi như cũ, không truyền 2 field mới.
- **Làm thế nào:**
  1. Kiểu `input`: `passwordHash: string | null`; thêm `avatarUrl?: string`, `emailVerified?: boolean`.
  2. Câu SQL:

     ```sql
     INSERT INTO users (email, password_hash, name, avatar_url, email_verified_at)
     VALUES ($1, $2, $3, $4, CASE WHEN $5::boolean THEN now() END)
     RETURNING *
     ```

     với tham số `[input.email, input.passwordHash, input.name, input.avatarUrl ?? null, input.emailVerified ?? false]`.
  3. `CASE WHEN $5 THEN now() END`: `$5` true → ghi giờ hiện tại; false → không có `ELSE` nên ra `NULL` (chưa xác minh). `::boolean` để Postgres biết `$5` là boolean.

**`updatePassword: async (id, passwordHash: string | null, db = pool)`** (chỉ đổi kiểu tham số)

- **Để làm gì:** truyền `null` để **xoá mật khẩu** (trường hợp 4 của bảng gộp). Câu SQL giữ nguyên.

### 7.4. `src/modules/auth/providers/identity-provider.ts` ★

**File này để làm gì:** định nghĩa "khuôn" chung cho mọi cách đăng nhập bên ngoài. Google (bước này), Zalo (phase 4) đều theo khuôn này, nên `AuthService` chỉ cần biết khuôn, không cần biết Google hay Zalo. Giống `PriceSource` / `BaseSource` bên guide giá vàng.

```
body client gửi ──→ provider.authenticate(body) ──→ ExternalProfile (cùng 1 dạng cho mọi provider)
{ idToken } (Google)                                  { provider, providerUserId, email, emailVerified, name, avatarUrl }
{ accessToken, phoneToken } (Zalo, phase 4)
```

- **`export enum ProviderName { GOOGLE = "google", ZALO = "zalo" }`**: tên các provider hỗ trợ. Value chính là phần cuối URL (`/social/google`) và giá trị cột `provider` trong DB.
  - **Vì sao enum, không gõ `"google"`:** chuỗi này xuất hiện ở `GoogleProvider`, `me.routes.ts` (`z.enum(ProviderName)`), test... Gõ sai 1 chỗ (`"gogle"`) thì TypeScript không bắt được; dùng `ProviderName.GOOGLE` thì gõ sai là báo lỗi ngay.
- **`export interface ExternalProfile`**: thông tin user mà mọi provider trả về sau khi kiểm tra token:
  - `provider: ProviderName`;
  - `providerUserId: string`: id ổn định của user bên provider (Google: `sub`);
  - `email?: string`: luôn chữ thường;
  - `emailVerified: boolean`: provider xác nhận email thuộc về user này;
  - `name?: string`, `avatarUrl?: string`.
- **`export interface IdentityProvider`**:
  - `readonly name: ProviderName`;
  - `authenticate: (body: unknown) => Promise<ExternalProfile>` (khai báo dạng arrow property, class implement bằng arrow field `authenticate = async (body) => { ... }`): nhận **body thô** của request (chưa parse), tự kiểm tra body bằng zod (Google cần `idToken`, Zalo cần `accessToken` + `phoneToken`), gọi provider kiểm tra token, trả profile. Token sai → ném `UnauthorizedError` với `ErrorCode.INVALID_PROVIDER_TOKEN` (401).
  - **Vì sao nhận body thô:** mỗi provider cần body khác nhau. Để provider tự parse thì route `/social/:provider` dùng chung cho mọi provider, không phải biết từng loại body.

**`export const findProvider = (providers: IdentityProvider[], name: string)` → `IdentityProvider`**

- **Để làm gì:** URL `/social/google` → lấy ra provider tên `"google"` trong danh sách app đang bật. `name` lấy thẳng từ URL nên là `string` bất kỳ (user gõ `/social/facebook` cũng được), chưa phải `ProviderName`.
- **Làm thế nào:**
  1. `const p = providers.find((x) => x.name === name)`.
  2. Không có → `throw new NotFoundError(`Login provider "${name}" is not available`, ErrorCode.UNKNOWN_PROVIDER)` (404). Gồm cả trường hợp `GOOGLE_CLIENT_IDS` để trống (Google không có trong danh sách).
  3. Có → `return p`.

### 7.5. `src/modules/auth/providers/google.provider.ts`: `GoogleProvider`

**File này để làm gì:** nhận `{ idToken }` từ web, nhờ thư viện `google-auth-library` kiểm tra token đó đúng là Google ký, cấp cho app mình, còn hạn; rồi đổi nội dung token sang `ExternalProfile`.

- **`Body`** = `z.object({ idToken: z.string().min(1).max(4096) })`: body hợp lệ là `{ "idToken": "eyJ..." }`. Tối đa 4096 ký tự để chặn chuỗi rác quá dài (ID token thật khoảng 1000 ký tự).
- **`export interface GoogleTokenVerifier`**: chỉ gồm hàm `verifyIdToken({ idToken, audience: string[] })` trả `Promise<{ getPayload(): TokenPayload | undefined }>`. Đây là phần nhỏ của `OAuth2Client` mà mình dùng.
  - **Để làm gì:** test truyền 1 object giả có `verifyIdToken`, không phải gọi Google thật. `TokenPayload` import kiểu từ `google-auth-library`.

**`export class GoogleProvider implements IdentityProvider`**

- `readonly name = ProviderName.GOOGLE`.
- `constructor(private readonly clientIds: string[], private readonly client: GoogleTokenVerifier = new OAuth2Client())`:
  - `clientIds`: danh sách Client ID từ env (`app.ts` truyền `env.GOOGLE_CLIENT_IDS`);
  - `client`: mặc định là `OAuth2Client` thật; test truyền bản giả.

**`authenticate = async (body: unknown)` → `Promise<ExternalProfile>`** (arrow field của class)

- **Để làm gì:** xử lý body của `POST /api/auth/social/google` (và `POST /api/me/identities/google`): từ `idToken` ra thông tin user Google đã được kiểm tra.
- **Làm thế nào:**
  1. `const { idToken } = Body.parse(body)`. Thiếu `idToken` → `ZodError` → `422`.
  2. Trong `try`: `payload = (await this.client.verifyIdToken({ idToken, audience: this.clientIds })).getPayload()`. `catch` (sai chữ ký, hết hạn, sai `aud`, chuỗi rác) → `throw new UnauthorizedError("Invalid Google token", ErrorCode.INVALID_PROVIDER_TOKEN)`.
  3. `!payload?.sub` → ném cùng lỗi 401.
  4. Trả:
     - `provider: ProviderName.GOOGLE`;
     - `providerUserId: payload.sub` (không dùng email làm id, vì email đổi được);
     - `email: payload.email?.toLowerCase()`;
     - `emailVerified: payload.email_verified === true` (đúng bằng `true`, không dùng truthy);
     - `name: payload.name`, `avatarUrl: payload.picture`.
- `verifyIdToken` tự làm hết phần khó: tải và cache khoá công khai của Google, kiểm tra chữ ký, `exp` (hạn), `iss` (`accounts.google.com`), `aud` (thuộc `audience`).
- **Bắt buộc truyền `audience`.** Không truyền thì ID token mà Google cấp cho **app khác** (ví dụ một app lừa đảo, user đăng nhập vào đó) cũng được server mình chấp nhận.

### 7.6. `src/modules/auth/identities.repo.ts`

**File này để làm gì:** đọc / ghi bảng `auth_identities` (7.2). Mọi hàm nhận `db: Db = pool` ở cuối: bình thường chạy trên `pool`, service truyền `tx` khi cần chạy chung transaction.

```
đăng nhập Google:   touch (có identity chưa? có thì cập nhật last_login_at)
                    → chưa có: create (gắn Google vào user cũ / user mới)
liên kết Google:    find (Google này đã thuộc ai chưa?) → create
màn Tài khoản:      listForUser (hiện danh sách cách đăng nhập)
huỷ liên kết:       listForUser (đếm) → delete
```

- **`export interface IdentityRow`**: 1 dòng của bảng: `id: string`, `user_id: string`, `provider: ProviderName`, `provider_user_id: string`, `email: string | null`, `created_at: Date`, `last_login_at: Date`.
- **`export const identitiesRepo = { ... }`**: object gồm 5 hàm dưới đây, mỗi hàm viết dạng `touch: async (provider, providerUserId, db: Db = pool) => { ... }`.

**`touch(provider, providerUserId, db = pool)` → `Promise<IdentityRow | undefined>`**

- **Để làm gì:** user bấm "Đăng nhập với Google": tài khoản Google này đã gắn với user nào chưa (trường hợp 1 của bảng gộp)? Có thì ghi luôn "vừa đăng nhập lúc này".
- **Làm thế nào:** 1 câu `UPDATE auth_identities SET last_login_at = now() WHERE provider = $1 AND provider_user_id = $2 RETURNING *`, trả `rows[0]`. Không có dòng nào → `undefined`. Tìm và cập nhật trong 1 câu, khỏi `SELECT` rồi `UPDATE`.

**`find(provider, providerUserId, db = pool)` → `Promise<IdentityRow | undefined>`**

- **Để làm gì:** user đang đăng nhập bấm "Liên kết Google": kiểm tra tài khoản Google này đã thuộc user nào chưa. Chỉ đọc, không cập nhật `last_login_at` (đây không phải đăng nhập).
- **Làm thế nào:** `SELECT * FROM auth_identities WHERE provider = $1 AND provider_user_id = $2`, trả `rows[0]`.

**`create({ userId, provider, providerUserId, email? }, db = pool)` → `Promise<void>`**

- **Để làm gì:** ghi "tài khoản Google `sub` này thuộc user `userId`". Gọi khi gộp vào user cũ, tạo user mới, hoặc liên kết thêm.
- **Làm thế nào:** `INSERT INTO auth_identities (user_id, provider, provider_user_id, email) VALUES ($1, $2, $3, $4)` với `email ?? null`. Vi phạm 1 trong 2 `UNIQUE` thì **không bắt**: để lỗi Postgres code `23505` bay ra cho service xử lý.

**`listForUser(userId, db = pool)` → `Promise<IdentityRow[]>`**

- **Để làm gì:** lấy mọi cách đăng nhập bên ngoài của 1 user: để `GET /api/me` trả `identities`, để `attachIdentity` biết user đã có Google khác chưa, để `unlinkProvider` đếm số cách đăng nhập còn lại.
- **Làm thế nào:** `SELECT * FROM auth_identities WHERE user_id = $1 ORDER BY created_at`, trả `rows`.

**`delete(userId, provider, db = pool)` → `Promise<boolean>`**

- **Để làm gì:** user bấm "Huỷ liên kết Google" trên màn Tài khoản.
- **Làm thế nào:** `DELETE FROM auth_identities WHERE user_id = $1 AND provider = $2`, trả `rowCount === 1` (true = đã xoá đúng 1 dòng).

### 7.7. `auth.service.ts`

**Sửa để làm gì:** thêm logic đăng nhập bằng provider (theo bảng gộp tài khoản), và sửa `login` cho user không có mật khẩu.

**`isUniqueViolation(err)` → `boolean`** (mới, cấp module)

- **Để làm gì:** nhận ra lỗi "vi phạm UNIQUE" của Postgres. Dùng ở `register` (email trùng) và `loginWithProvider` (2 request chạy cùng lúc).
- **Làm thế nào:** `const isUniqueViolation = (err: unknown) => (err as { code?: string }).code === PG_UNIQUE_VIOLATION`. Trong `register`, thay đoạn so sánh `code` viết tay bằng `if (isUniqueViolation(err))`; lỗi `409 EMAIL_TAKEN` không đổi.

**`export interface AuthDeps { mailer: Mailer; providers: IdentityProvider[] }`** (thêm `providers`)

- **Để làm gì:** danh sách provider đang bật (app thật: `[GoogleProvider]` nếu có env; test: `[FakeProvider]`). Truyền vào qua constructor như `mailer` ở phase 1, service không tự `new GoogleProvider()`. Constructor `AuthService` không đổi; `app.ts` truyền `deps` đã có `providers` (7.10).

**`login = async (input, client)`** (sửa)

- **Để làm gì:** user tạo tài khoản bằng Google (chưa có mật khẩu) mà thử đăng nhập email + mật khẩu → phải trả `401 INVALID_CREDENTIALS` như sai mật khẩu, và trả lời chậm như nhau.
- **Làm thế nào:**
  1. `const user = await usersRepo.findByEmail(input.email)`.
  2. `const ok = await verifyPassword(input.password, user?.password_hash ?? (await DUMMY_PASSWORD_HASH))`: không có user **hoặc** user không có mật khẩu (`null`) thì vẫn băm 1 lần với mật khẩu giả, để thời gian trả lời giống nhau.
  3. `if (!user?.password_hash || !ok)` → `throw new UnauthorizedError("Invalid email or password", ErrorCode.INVALID_CREDENTIALS)`.
  4. Trả `{ user, tokens }` như cũ.

**`loginWithProvider = async (providerName: string, body: unknown, client: ClientInfo)` → `Promise<{ user: PublicUser; tokens: Tokens; isNewUser: boolean }>`**

- **Để làm gì:** xử lý `POST /api/auth/social/google`: web gửi `idToken`, server trả `{ user, tokens, isNewUser }`.
- **Làm thế nào:**
  1. `const profile = await findProvider(this.deps.providers, providerName).authenticate(body)`. Bước này gọi mạng (Google), nên để **ngoài** transaction, không giữ connection DB trong lúc chờ mạng.
  2. `let result` rồi trong `try`: `result = await withTransaction((tx) => this.findOrCreateUser(profile, tx))`.
  3. `catch (err)`: `!isUniqueViolation(err)` → `throw err`. Là lỗi UNIQUE → chạy lại **đúng 1 lần**: `result = await withTransaction((tx) => this.findOrCreateUser(profile, tx))` (lần 2 lỗi thì để bay ra).
  4. Trả `{ user: toPublicUser(result.user), tokens: await startSession(result.user, client), isNewUser: result.isNewUser }`.
- **Vì sao chạy lại?** User bấm nút Google 2 lần liền (lần đầu đăng nhập): 2 request cùng thấy "chưa có user" và cùng `INSERT`. Request thua dính lỗi UNIQUE, transaction của nó rollback. Chạy lại thì lần này nó gặp trường hợp (1): tìm thấy user request kia vừa tạo.

**`private findOrCreateUser = async (p: ExternalProfile, tx: Db)` → `Promise<{ user: UserRow; isNewUser: boolean }>`**

- **Để làm gì:** làm đúng bảng gộp tài khoản ở trên: từ profile Google, ra user của mình. Mọi câu SQL truyền `tx`, để lỗi ở đâu thì huỷ hết.
- **Làm thế nào:**
  1. **Trường hợp 1:** `const identity = await identitiesRepo.touch(p.provider, p.providerUserId, tx)`. Có → `const user = await usersRepo.findById(identity.user_id, tx)`; có user → `return { user, isNewUser: false }`. (Có identity mà không ra user thì đi tiếp.)
  2. **Trường hợp 2:** `!p.email || !p.emailVerified` → `throw new BadRequestError("Provider account has no verified email", ErrorCode.EMAIL_NOT_VERIFIED)`.
  3. **Trường hợp 3, 4:** `const existing = await usersRepo.findByEmail(p.email, tx)`. Có:
     - `!existing.email_verified_at` (trường hợp 4), theo thứ tự:
       - `await usersRepo.updatePassword(existing.id, null, tx)`: xoá mật khẩu;
       - `await usersRepo.markEmailVerified(existing.id, tx)`;
       - `await sessionsRepo.revokeAllForUser(existing.id, undefined, tx)`: thu hồi **mọi** phiên.
     - `await this.attachIdentity(existing.id, p, tx)` (có thể ném `409`, xem dưới).
     - Đọc lại `const user = await usersRepo.findById(existing.id, tx)` (vì có thể vừa xoá mật khẩu / xác minh email), `return { user, isNewUser: false }`.
  4. **Trường hợp 5:**
     - `const user = await usersRepo.create({ email: p.email, passwordHash: null, name, avatarUrl: p.avatarUrl, emailVerified: true }, tx)`, với `name = p.name?.trim() || p.email.split("@")[0] || "User"` (Google không có tên thì lấy phần trước `@` của email).
     - `await identitiesRepo.create({ userId: user.id, provider: p.provider, providerUserId: p.providerUserId, email: p.email }, tx)`. Gọi thẳng `create`, không qua `attachIdentity`: user vừa tạo chắc chắn chưa có identity nào.
     - `return { user, isNewUser: true }`.

**`private attachIdentity = async (userId: string, p: ExternalProfile, tx: Db)` → `Promise<void>`**

- **Để làm gì:** gắn tài khoản Google vào user **có sẵn** (tìm được qua email ở trường hợp 3/4), nhưng chặn trước trường hợp user đó đã có **1 tài khoản Google khác** (3b/4b).
- **Làm thế nào:**
  1. `const linked = await identitiesRepo.listForUser(userId, tx)`.
  2. `linked.some((i) => i.provider === p.provider)` → `throw new ConflictError(`Already linked another ${p.provider} account`, ErrorCode.PROVIDER_ALREADY_LINKED)` (409). Đây chắc chắn là tài khoản Google **khác**, vì bước 1 của `findOrCreateUser` đã không tìm thấy `sub` này.
  3. Ngược lại: `await identitiesRepo.create({ userId, provider: p.provider, providerUserId: p.providerUserId, email: p.email }, tx)`.
- **Vì sao ném lỗi trong transaction?** Ở trường hợp 4, mật khẩu đã bị xoá, email đã đánh dấu xác minh, phiên đã thu hồi **trước** khi gọi hàm này. Ném lỗi trong `tx` thì tất cả rollback: tài khoản giữ nguyên như chưa có gì xảy ra.
- **Vì sao không để UNIQUE `(user_id, provider)` tự chặn?** Lỗi UNIQUE sẽ bị `loginWithProvider` hiểu nhầm là "2 request song song", chạy lại, lần 2 vẫn lỗi rồi bay ra thành `500`.

### 7.8. `auth.routes.ts`

**Sửa để làm gì:** thêm route web gọi sau khi user bấm nút Google.

| Route | Các bước trong handler | Trả về |
| --- | --- | --- |
| `POST /social/:provider` | `await service.loginWithProvider(String(req.params.provider), req.body, clientInfo(req))` | `200` + kết quả (`res.json(...)`) |

- Đặt sau `/login`, gắn middleware `limit` như `/login`: `r.post("/social/:provider", limit, async (req, res) => { ... })`.
- `:provider` là phần URL: `/social/google` → `req.params.provider = "google"`. `String(...)` ép về chuỗi.
- Route **không** parse body bằng schema: truyền `req.body` thô, provider tự kiểm tra (7.4).

### 7.9. `me.schema.ts` + `me.service.ts` + `me.routes.ts`

**Sửa để làm gì:** màn "Tài khoản" của user: xem các cách đăng nhập, liên kết / huỷ liên kết Google, đặt mật khẩu lần đầu cho user chỉ có Google.

#### `src/modules/me/me.schema.ts`

- **`export const changePasswordSchema`**: `currentPassword` thành **không bắt buộc**: `z.string().min(1).max(128).optional()`. `newPassword` và `.refine` "mật khẩu mới khác mật khẩu cũ" giữ như phase 1.
  - **Để làm gì:** user chỉ có Google gọi `PUT /api/me/password` với body `{ "newPassword": "my-new-pass" }` (không có `currentPassword`) để **đặt mật khẩu lần đầu**.
  - Schema không biết user có mật khẩu hay chưa (cần tra DB), nên service mới quyết định có bắt `currentPassword` hay không.
- **`export const deleteAccountSchema`** = `z.object({ password: z.string().min(1).max(128).optional() })`.
  - **Để làm gì:** user chỉ có Google xoá tài khoản bằng `DELETE /api/me` với body `{}`: không có mật khẩu nào để nhập.

#### `src/modules/me/me.service.ts`

**`export interface MeDeps { providers: IdentityProvider[] }`**

- **Để làm gì:** `linkProvider` cần danh sách provider (giống `AuthService`) để kiểm tra `idToken` khi user bấm "Liên kết Google".

**`constructor(private readonly deps: MeDeps)`** (mới: từ bước này `MeService` **bắt buộc** nhận `deps`)

- **Để làm gì:** đưa danh sách provider vào `MeService` từ bên ngoài, đúng kiểu _dependency injection_ đã làm với `AuthService` ở phase 1 (5.7): app thật truyền `GoogleProvider`, test truyền `FakeProvider`.
- **Làm thế nào:**
  1. Phase 1, `MeService` chưa có constructor. Thêm dòng đầu tiên trong class:

     ```ts
     // trước
     export class MeService {
       private getUser = async (userId: string) => { ... };
     }

     // sau
     export class MeService {
       constructor(private readonly deps: MeDeps) {}
       private getUser = async (userId: string) => { ... };
     }
     ```

  2. Trong method, lấy provider bằng `this.deps.providers`.
  3. **Chỗ phải sửa theo:** `new MeService()` không truyền gì giờ báo lỗi TypeScript. Sửa `app.ts` thành `new MeService(deps)` (7.10).

**`isUniqueViolation(err)` → `boolean`** (cấp module, giống bên `auth.service.ts`): `(err as { code?: string }).code === "23505"`. Dùng trong `linkProvider`.

`getUser` (private, `404 USER_NOT_FOUND`), `updateProfile`, `listSessions`, `revokeSession`, `revokeOtherSessions` không đổi.

**`getProfile = async (userId)`** (sửa) → profile + `identities`

- **Để làm gì:** `GET /api/me` trả thêm danh sách cách đăng nhập đã liên kết, để màn "Tài khoản" hiện "Google: an@gmail.com, liên kết ngày ..." và nút "Huỷ liên kết".
- **Làm thế nào:**
  1. `const user = await this.getUser(userId)`.
  2. `const identities = await identitiesRepo.listForUser(userId)`.
  3. `return { ...toPublicUser(user), identities: identities.map((i) => ({ provider: i.provider, email: i.email, linkedAt: i.created_at })) }`.

**`changePassword = async (userId, currentSessionId, input)`** (sửa)

- **Để làm gì:** `PUT /api/me/password`. User có mật khẩu → đổi mật khẩu như phase 1. User chỉ có Google → **đặt mật khẩu lần đầu**, không cần mật khẩu cũ.
- **Làm thế nào:**
  1. `const user = await this.getUser(userId)`.
  2. `if (user.password_hash)`: `const ok = input.currentPassword && (await verifyPassword(input.currentPassword, user.password_hash))`. `!ok` (thiếu hoặc sai) → `throw new UnauthorizedError("Current password is incorrect", ErrorCode.WRONG_PASSWORD)`.
  3. `password_hash` là `null` → bỏ qua bước 2.
  4. Như phase 1: `const hash = await hashPassword(input.newPassword)`, rồi `withTransaction`: `usersRepo.updatePassword(userId, hash, tx)` + `sessionsRepo.revokeAllForUser(userId, currentSessionId, tx)`.

**`deleteAccount = async (userId, input)`** (sửa)

- **Để làm gì:** `DELETE /api/me`. Có mật khẩu thì vẫn bắt nhập lại; không có thì xoá luôn.
- **Làm thế nào:** `const user = await this.getUser(userId)`; `if (user.password_hash)`: thiếu hoặc sai `input.password` → `throw new UnauthorizedError("Password is incorrect", ErrorCode.WRONG_PASSWORD)` (401); rồi `await usersRepo.delete(userId)`.

**`linkProvider = async (userId: string, providerName: string, body: unknown)` → profile như `getProfile`**

- **Để làm gì:** user đang đăng nhập (bằng email chẳng hạn) bấm "Liên kết Google" trên màn Tài khoản → web gọi `POST /api/me/identities/google { "idToken": "eyJ..." }`. Sau đó user đăng nhập bằng Google được, ra đúng tài khoản này. Email Google khác email tài khoản cũng được.
- **Làm thế nào** (không dùng transaction):
  1. `const profile = await findProvider(this.deps.providers, providerName).authenticate(body)`.
  2. `const owner = await identitiesRepo.find(profile.provider, profile.providerUserId)`: Google này đã thuộc ai chưa.
  3. `owner?.user_id === userId` → `return this.getProfile(userId)` (đã liên kết rồi, không làm gì).
  4. `owner` thuộc user khác → `throw new ConflictError("This account is linked to another user", ErrorCode.IDENTITY_IN_USE)` (409).
  5. Trong `try`: `await identitiesRepo.create({ userId, provider: profile.provider, providerUserId: profile.providerUserId, email: profile.email })`.
  6. `catch (err)`:
     - `!isUniqueViolation(err)` → `throw err`;
     - lỗi UNIQUE → `const raced = await identitiesRepo.find(profile.provider, profile.providerUserId)` để xem Google này **giờ** thuộc ai:
       - `raced?.user_id === userId` → `return this.getProfile(userId)` (1 request song song của chính user vừa liên kết xong);
       - `raced` thuộc user khác → ném lại `ConflictError` với `ErrorCode.IDENTITY_IN_USE` (user khác vừa giành trước);
       - không thuộc ai → `throw new ConflictError(`Already linked another ${profile.provider} account`, ErrorCode.PROVIDER_ALREADY_LINKED)`: dính `UNIQUE (user_id, provider)`, tức user đã liên kết **1 tài khoản Google khác**.
  7. `return this.getProfile(userId)`.
- **Vì sao phải `find` lại sau lỗi UNIQUE?** Bảng có 2 ràng buộc UNIQUE, lỗi `23505` không nói rõ dính cái nào. Kiểm tra ở bước 2–4 chưa đủ, vì request khác có thể chen vào giữa bước 2 và bước 5.

**`unlinkProvider = async (userId: string, provider: ProviderName)` → `Promise<void>`**

- **Để làm gì:** user bấm "Huỷ liên kết Google" → `DELETE /api/me/identities/google`. **Không cho** huỷ cách đăng nhập cuối cùng, kẻo user không vào được tài khoản nữa.
- **Làm thế nào** (cả hàm trong `await withTransaction(async (tx) => { ... })`):
  1. `const { rows } = await tx.query<UserRow>("SELECT * FROM users WHERE id = $1 FOR UPDATE", [userId])`. `FOR UPDATE` = khoá dòng user này tới khi transaction xong. `rows[0]` không có → `throw new NotFoundError("User not found", ErrorCode.USER_NOT_FOUND)`.
  2. `const identities = await identitiesRepo.listForUser(userId, tx)`. Không có cái nào `provider` khớp → `throw new NotFoundError(`No linked ${provider} account`, ErrorCode.IDENTITY_NOT_FOUND)`.
  3. `const methods = identities.length + (user.password_hash ? 1 : 0)`: số cách đăng nhập = số identity + 1 nếu có mật khẩu. `methods <= 1` → `throw new BadRequestError("Cannot remove your only sign-in method", ErrorCode.LAST_LOGIN_METHOD)`.
  4. `await identitiesRepo.delete(userId, provider, tx)`.
- **Vì sao cần `FOR UPDATE`?** User có Google + Zalo, gửi 2 request huỷ cùng lúc. Không khoá thì cả 2 đều đếm được "2 cách", cả 2 cùng xoá, user không còn cách nào đăng nhập. Có khoá thì request sau phải chờ, lúc đếm chỉ còn 1 cách → `400`.

#### `src/modules/me/me.routes.ts`

Khai báo ở đầu file, cạnh `idParam`: `const providerParam = z.object({ provider: z.enum(ProviderName) })` (import `ProviderName` từ `@/modules/auth/providers/identity-provider`). Zod 4 nhận thẳng TS enum: chỉ chấp nhận các value `"google"`, `"zalo"`. URL `/identities/facebook` → `422`.

| Route | Các bước trong handler | Trả về |
| --- | --- | --- |
| `POST /identities/:provider` | `await service.linkProvider(currentAuth(req).userId, String(req.params.provider), req.body)`. Không dùng `providerParam`: `findProvider` tự báo `404 UNKNOWN_PROVIDER` | `200` + profile (như `GET /me`) |
| `DELETE /identities/:provider` | `await service.unlinkProvider(currentAuth(req).userId, providerParam.parse(req.params).provider)` | `204` không body |

`unlinkProvider` nhận `ProviderName`, nên phải parse bằng `providerParam` để có đúng kiểu. `meRouter` viết dạng `export const meRouter = (service: MeService) => { ... }`. Cả 2 route nằm trong `meRouter`, đã có `requireAuth` cho cả router.

### 7.10. `app.ts`

**Sửa để làm gì:** bật `GoogleProvider` khi env có Client ID, và truyền danh sách provider vào cả `AuthService` lẫn `MeService`.

**`export interface AppDeps`**: thêm `providers: IdentityProvider[]` (cạnh `mailer`, `authRateLimitMax` của phase 1).

**`const defaultProviders = ()` → `IdentityProvider[]`**

- **Để làm gì:** provider nào có cấu hình trong env thì bật. Phase 4 thêm Zalo vào đây.
- **Làm thế nào:** `const list: IdentityProvider[] = []`; `env.GOOGLE_CLIENT_IDS.length > 0` → `list.push(new GoogleProvider(env.GOOGLE_CLIENT_IDS))`; `return list`.

**`export const createApp = (overrides: Partial<AppDeps> = {})`** (sửa)

1. Trong `deps`, thêm `providers: overrides.providers ?? defaultProviders()`. Test truyền `providers` của nó; không truyền thì dùng bản thật.
2. `new AuthService(deps)` giữ nguyên (giờ `deps` có `providers`).
3. Đổi `meRouter(new MeService())` thành `meRouter(new MeService(deps))` (constructor mới ở 7.9).

**Cạm bẫy:**

- **Tin `email` từ client.** Server chỉ được tin những gì đọc ra từ ID token **sau khi đã verify**. Client gửi `{ idToken, email }` thì bỏ qua `email`.
- Quên `audience` → nhận cả token cấp cho app khác.
- Gộp theo email khi `email_verified` không phải `true` → bị chiếm tài khoản.
- Gộp vào tài khoản chưa xác minh email mà không xoá mật khẩu → bị chiếm tài khoản (trường hợp 4).
- Gộp theo email mà gọi thẳng `identitiesRepo.create` thay vì `attachIdentity` → user đã có tài khoản Google khác thì dính UNIQUE, bị chạy lại rồi thành `500`. Kiểm tra `PROVIDER_ALREADY_LINKED` phải nằm **trong** transaction, để các bước xoá mật khẩu / thu hồi phiên trước đó được rollback.
- `linkProvider` coi mọi lỗi UNIQUE là `PROVIDER_ALREADY_LINKED` → báo sai khi thật ra là request song song (nên trả thành công) hoặc tài khoản vừa bị user khác giành (`IDENTITY_IN_USE`).
- **Google chặn đăng nhập trong webview nhúng** (lỗi `disallowed_useragent`). Nút Google có thể **không chạy được bên trong Zalo Mini App**. Trong mini-app dùng Zalo (phase 4) hoặc SĐT (phase 3). Google dành cho web.
- `verifyIdToken` cần mạng để tải khoá công khai lần đầu. Server không ra được internet thì mọi lần đăng nhập Google đều `401`.

**Test:**

**`tests/helpers.ts`:**

- **`export class FakeProvider implements IdentityProvider`**: provider giả, không gọi Google.
  - `constructor(readonly name: ProviderName)`.
  - `readonly profiles = new Map<string, Omit<ExternalProfile, "provider">>()`: test tự `set` trước, ví dụ `google.profiles.set("tok-an", { providerUserId: "g-an", email: "an@gmail.com", emailVerified: true })`. Khi đó body `{ "idToken": "tok-an" }` = "đăng nhập bằng tài khoản Google của An".
  - `authenticate = async (body: unknown)`: `const key = (body as { idToken?: string })?.idToken ?? ""`; `this.profiles.get(key)` không có → `throw new UnauthorizedError("Invalid token", ErrorCode.INVALID_PROVIDER_TOKEN)`; có → `return { provider: this.name, ...p }`.
  - `FakeMailer` của phase 1 cũng viết method dạng arrow field: `send = async (msg: MailMessage) => { ... }`, `lastToken = (to: string): string => { ... }`.
- **`export const testApp = (overrides: Partial<AppDeps> = {}) => { ... }`**: tạo thêm `const google = new FakeProvider(ProviderName.GOOGLE)`, gọi `createApp({ mailer, providers: [google], ...overrides })`, trả `{ app, mailer, google }`.

**`tests/google-provider.test.ts`** (unit test, không cần DB, `verifyIdToken` giả bằng `vi.fn`):

| Ca | Mong đợi |
| --- | --- |
| Payload `{ sub: "123", email: "An@Gmail.com", email_verified: true, name, picture }` | Ra `ExternalProfile` với email chữ thường; `verifyIdToken` được gọi với `audience: ["web-id", "android-id"]` |
| `verifyIdToken` ném lỗi | `statusCode: 401` |
| Body `{}` | Lỗi là `ZodError` |

**`tests/google.test.ts`** (`beforeEach`: `resetDb()`, `google.profiles.clear()`, rồi `set("tok-an", ...)`). So mã lỗi bằng enum: `expect(res.body.error.code).toBe(ErrorCode.UNKNOWN_PROVIDER)`. Bảng dưới ghi chuỗi client nhận:

| Ca | Mong đợi |
| --- | --- |
| Lần đầu đăng nhập Google | `isNewUser: true`, `emailVerified: true`, `hasPassword: false`; `/me` có `identities` |
| Lần sau | `isNewUser: false`, cùng `user.id` |
| 2 request lần đầu song song (`Promise.all`) | Cả 2 `200`, cùng `user.id`; DB chỉ 1 user |
| Token sai / `/social/facebook` | `401` / `404 UNKNOWN_PROVIDER` |
| Google `emailVerified: false` | `400 EMAIL_NOT_VERIFIED` (từ bước 8 sửa thành: tạo user không có email) |
| Gộp vào user email **đã** xác minh | Cùng id, mật khẩu cũ vẫn đăng nhập được |
| Gộp vào user email **chưa** xác minh | `hasPassword: false`; mật khẩu của kẻ gian → `401`; refresh token của kẻ gian → `401` |
| User (email chưa xác minh) đã liên kết Google A, rồi đăng nhập bằng Google B mang đúng email user | `409 PROVIDER_ALREADY_LINKED`; mật khẩu cũ vẫn đăng nhập được (đã rollback) |
| User chỉ có Google | Login mật khẩu → `401`; `PUT /me/password { newPassword }` → `204`, sau đó login mật khẩu được; `DELETE /me` với `{}` → `204` |
| User email liên kết Google (email Google khác) | `200`; sau đó đăng nhập Google ra đúng user email |
| Google đã thuộc user khác | `409 IDENTITY_IN_USE` |
| Huỷ cách đăng nhập duy nhất | `LAST_LOGIN_METHOD`; đặt mật khẩu xong thì huỷ được (`204`) |

**Thử với Google thật:** điền `GOOGLE_CLIENT_IDS`, làm 1 trang HTML theo mẫu client ở trên (origin `http://localhost:5173` phải nằm trong Authorized JavaScript origins), bấm đăng nhập rồi xem response.

---

# PHẦN 2. CODE ĐÁP ÁN

Chỉ liệt kê file **mới hoặc có sửa**, nội dung là **cả file** tại cuối bước. Test được thu gọn, bấm để mở.

<a id="p2-b7"></a>

## Bước 7. Đăng nhập Google

Thứ tự viết: `.env.example` → `src/config/env.ts` → `src/errors.ts` → `migrations/003_auth_identities.sql` → `src/modules/users/users.repo.ts` → `src/modules/auth/providers/identity-provider.ts` → `src/modules/auth/providers/google.provider.ts` → `src/modules/auth/identities.repo.ts` → `src/modules/auth/auth.service.ts` → `src/modules/auth/auth.routes.ts` → `src/modules/me/me.schema.ts` → `src/modules/me/me.service.ts` → `src/modules/me/me.routes.ts` → `src/app.ts`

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
  MAIL_FROM: z.string().default("Rian <no-reply@rian.tech>"),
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

**`src/errors.ts`**

```ts
/**
 * Mọi mã lỗi trả cho client nằm ở 1 chỗ. Client `switch` theo mã này (không theo message).
 * Gõ sai tên (ErrorCode.EMAL_TAKEN) thì TypeScript báo lỗi ngay; gõ sai chuỗi thì không ai biết.
 * Khai báo trước các class bên dưới vì enum không được "hoist" như function.
 */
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
  // Phase 1: email + mật khẩu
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
  // Phase 2: đăng nhập Google
  UNKNOWN_PROVIDER = "UNKNOWN_PROVIDER",
  INVALID_PROVIDER_TOKEN = "INVALID_PROVIDER_TOKEN",
  EMAIL_NOT_VERIFIED = "EMAIL_NOT_VERIFIED",
  PROVIDER_ALREADY_LINKED = "PROVIDER_ALREADY_LINKED",
  IDENTITY_IN_USE = "IDENTITY_IN_USE",
  IDENTITY_NOT_FOUND = "IDENTITY_NOT_FOUND",
  LAST_LOGIN_METHOD = "LAST_LOGIN_METHOD",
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
  constructor(message = "Bad request", code: ErrorCode = ErrorCode.BAD_REQUEST) {
    super(400, message, code);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Authentication required", code: ErrorCode = ErrorCode.UNAUTHORIZED) {
    super(401, message, code);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Forbidden", code: ErrorCode = ErrorCode.FORBIDDEN) {
    super(403, message, code);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Not found", code: ErrorCode = ErrorCode.NOT_FOUND) {
    super(404, message, code);
  }
}

export class ConflictError extends AppError {
  constructor(message = "Conflict", code: ErrorCode = ErrorCode.CONFLICT) {
    super(409, message, code);
  }
}

export class TooManyRequestsError extends AppError {
  constructor(message = "Too many requests", code: ErrorCode = ErrorCode.TOO_MANY_REQUESTS) {
    super(429, message, code);
  }
}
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

export enum Role {
  USER = "user",
  ADMIN = "admin",
}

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
export const toPublicUser = (u: UserRow) => ({
  id: u.id,
  email: u.email,
  emailVerified: u.email_verified_at !== null,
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

  create: async (
    input: {
      email: string;
      passwordHash: string | null;
      name: string;
      avatarUrl?: string;
      emailVerified?: boolean; // true khi provider đã xác minh email (Google)
    },
    db: Db = pool,
  ): Promise<UserRow> => {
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
  delete: async (id: string): Promise<void> => {
    await pool.query("DELETE FROM users WHERE id = $1", [id]);
  },
};
```

**`src/modules/auth/providers/identity-provider.ts`**

```ts
import { ErrorCode, NotFoundError } from "@/errors";

/** Tên các provider hỗ trợ. Giá trị (chuỗi) chính là phần cuối URL: /social/google. */
export enum ProviderName {
  GOOGLE = "google",
  ZALO = "zalo",
}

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
  authenticate: (body: unknown) => Promise<ExternalProfile>;
}

export const findProvider = (providers: IdentityProvider[], name: string): IdentityProvider => {
  const p = providers.find((x) => x.name === name);
  // Provider chưa cấu hình (vd thiếu GOOGLE_CLIENT_IDS) cũng coi như không tồn tại.
  if (!p) {
    throw new NotFoundError(`Login provider "${name}" is not available`, ErrorCode.UNKNOWN_PROVIDER);
  }
  return p;
};
```

**`src/modules/auth/providers/google.provider.ts`**

```ts
import { OAuth2Client, type TokenPayload } from "google-auth-library";
import { z } from "zod";
import { ErrorCode, UnauthorizedError } from "@/errors";
import { type ExternalProfile, type IdentityProvider, ProviderName } from "./identity-provider";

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
  readonly name = ProviderName.GOOGLE;

  constructor(
    private readonly clientIds: string[],
    private readonly client: GoogleTokenVerifier = new OAuth2Client(),
  ) {}

  authenticate = async (body: unknown): Promise<ExternalProfile> => {
    const { idToken } = Body.parse(body);
    let payload: TokenPayload | undefined;
    try {
      payload = (
        await this.client.verifyIdToken({ idToken, audience: this.clientIds })
      ).getPayload();
    } catch {
      throw new UnauthorizedError("Invalid Google token", ErrorCode.INVALID_PROVIDER_TOKEN);
    }
    if (!payload?.sub) {
      throw new UnauthorizedError("Invalid Google token", ErrorCode.INVALID_PROVIDER_TOKEN);
    }
    return {
      provider: ProviderName.GOOGLE,
      providerUserId: payload.sub, // dùng sub, KHÔNG dùng email làm id (email có thể đổi)
      email: payload.email?.toLowerCase(),
      emailVerified: payload.email_verified === true,
      name: payload.name,
      avatarUrl: payload.picture,
    };
  };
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
  touch: async (provider: ProviderName, providerUserId: string, db: Db = pool) => {
    const { rows } = await db.query<IdentityRow>(
      `UPDATE auth_identities SET last_login_at = now()
        WHERE provider = $1 AND provider_user_id = $2
       RETURNING *`,
      [provider, providerUserId],
    );
    return rows[0];
  },

  find: async (provider: ProviderName, providerUserId: string, db: Db = pool) => {
    const { rows } = await db.query<IdentityRow>(
      "SELECT * FROM auth_identities WHERE provider = $1 AND provider_user_id = $2",
      [provider, providerUserId],
    );
    return rows[0];
  },

  create: async (
    input: { userId: string; provider: ProviderName; providerUserId: string; email?: string },
    db: Db = pool,
  ): Promise<void> => {
    await db.query(
      `INSERT INTO auth_identities (user_id, provider, provider_user_id, email)
       VALUES ($1, $2, $3, $4)`,
      [input.userId, input.provider, input.providerUserId, input.email ?? null],
    );
  },

  listForUser: async (userId: string, db: Db = pool): Promise<IdentityRow[]> => {
    const { rows } = await db.query<IdentityRow>(
      "SELECT * FROM auth_identities WHERE user_id = $1 ORDER BY created_at",
      [userId],
    );
    return rows;
  },

  delete: async (userId: string, provider: ProviderName, db: Db = pool): Promise<boolean> => {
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
      if (isUniqueViolation(err)) {
        throw new ConflictError("Email already registered", ErrorCode.EMAIL_TAKEN);
      }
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
    if (!p.email || !p.emailVerified) {
      throw new BadRequestError(
        "Provider account has no verified email",
        ErrorCode.EMAIL_NOT_VERIFIED,
      );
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

  // ---------- Xác minh email ----------

  verifyEmail = async (token: string) => {
    const userId = await userTokensRepo.consume(sha256(token), TokenPurpose.VERIFY_EMAIL);
    if (!userId) throw new BadRequestError("Invalid or expired link", ErrorCode.INVALID_TOKEN);
    await usersRepo.markEmailVerified(userId);
  };

  resendVerification = async (userId: string) => {
    const user = await usersRepo.findById(userId);
    if (!user) throw new UnauthorizedError();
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
    const token = randomToken();
    await withTransaction(async (tx) => {
      // link cũ hết hiệu lực
      await userTokensRepo.invalidateAll(user.id, TokenPurpose.VERIFY_EMAIL, tx);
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
    this.sendInBackground(verifyEmailMessage(user.email, user.name, token));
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
    this.sendInBackground(resetPasswordMessage(user.email, user.name, token));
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
import {
  BadRequestError,
  ConflictError,
  ErrorCode,
  NotFoundError,
  UnauthorizedError,
} from "@/errors";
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
    if (user.password_hash) {
      const ok =
        input.currentPassword && (await verifyPassword(input.currentPassword, user.password_hash));
      if (!ok) {
        throw new UnauthorizedError("Current password is incorrect", ErrorCode.WRONG_PASSWORD);
      }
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
        throw new ConflictError(
          "This account is linked to another user",
          ErrorCode.IDENTITY_IN_USE,
        );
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
      const methods = identities.length + (user.password_hash ? 1 : 0);
      if (methods <= 1) {
        throw new BadRequestError(
          "Cannot remove your only sign-in method",
          ErrorCode.LAST_LOGIN_METHOD,
        );
      }
      await identitiesRepo.delete(userId, provider, tx);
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
import { ProviderName } from "@/modules/auth/providers/identity-provider";
import { changePasswordSchema, deleteAccountSchema, updateProfileSchema } from "./me.schema";
import type { MeService } from "./me.service";

const idParam = z.object({ id: z.uuid() });
const providerParam = z.object({ provider: z.enum(ProviderName) });

export const meRouter = (service: MeService) => {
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
};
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
const defaultProviders = (): IdentityProvider[] => {
  const list: IdentityProvider[] = [];
  if (env.GOOGLE_CLIENT_IDS.length > 0) list.push(new GoogleProvider(env.GOOGLE_CLIENT_IDS));
  return list;
};

export const createApp = (overrides: Partial<AppDeps> = {}) => {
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

export const testApp = (overrides: Partial<AppDeps> = {}) => {
  const mailer = new FakeMailer();
  const google = new FakeProvider(ProviderName.GOOGLE);
  const app = createApp({ mailer, providers: [google], ...overrides });
  return { app, mailer, google };
};

/** Xoá sạch dữ liệu giữa các test. CASCADE xoá luôn bảng con. */
export const resetDb = async () => {
  await pool.query("TRUNCATE users CASCADE");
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
  await pool.query("UPDATE users SET role = 'admin' WHERE id = $1", [u.user.id]);
  const res = await request(app)
    .post("/api/auth/refresh")
    .send({ refreshToken: u.tokens.refreshToken });
  return `Bearer ${res.body.tokens.accessToken}`;
};
```

</details>

<details><summary><code>tests/google-provider.test.ts</code></summary>

```ts
import type { TokenPayload } from "google-auth-library";
import { describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import { GoogleProvider, type GoogleTokenVerifier } from "@/modules/auth/providers/google.provider";
import { ProviderName } from "@/modules/auth/providers/identity-provider";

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
      provider: ProviderName.GOOGLE,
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
import { ErrorCode } from "@/errors";
import { ProviderName } from "@/modules/auth/providers/identity-provider";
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
      { provider: ProviderName.GOOGLE, email: "an@gmail.com", linkedAt: expect.any(String) },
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
    expect(res.body.error.code).toBe(ErrorCode.UNKNOWN_PROVIDER);
  });

  it("Google không xác minh email -> 400 EMAIL_NOT_VERIFIED", async () => {
    google.profiles.set("tok-unverified", {
      providerUserId: "g-x",
      email: "x@corp.com",
      emailVerified: false,
    });
    const res = await googleLogin("tok-unverified");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe(ErrorCode.EMAIL_NOT_VERIFIED);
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
    expect(res.body.error.code).toBe(ErrorCode.PROVIDER_ALREADY_LINKED);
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
    expect(res.body.identities[0].provider).toBe(ProviderName.GOOGLE);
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
    expect(res.body.error.code).toBe(ErrorCode.IDENTITY_IN_USE);
  });

  it("không huỷ được cách đăng nhập duy nhất; có mật khẩu rồi thì huỷ được", async () => {
    const g = await googleLogin("tok-an");
    const bearer = `Bearer ${g.body.tokens.accessToken}`;
    const blocked = await request(app)
      .delete("/api/me/identities/google")
      .set("Authorization", bearer);
    expect(blocked.body.error.code).toBe(ErrorCode.LAST_LOGIN_METHOD);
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
