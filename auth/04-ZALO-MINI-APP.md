# Phase 4 — Đăng nhập Zalo Mini App

[← Phase 3](03-PHONE-OTP-ZNS.md) · [README](README.md) · **Phase 4**

Cần làm xong phase 1–3 trước. Phase này dùng lại:

- Interface `IdentityProvider` và hàm gộp tài khoản (phase 2).
- Cột `users.phone` (phase 3).

| Bước | Nội dung | Hướng dẫn | Đáp án |
| --- | --- | --- | --- |
| 9 | Đăng nhập Zalo Mini App, lấy SĐT từ Zalo | [P1](#p1-b9) | [P2](#p2-b9) |
| ★ | Cách thêm cách đăng nhập mới | [Xem](#them-provider) | |
| | Mở rộng sau | [Xem](#mo-rong) | |
| | Lỗi hay gặp (phase 2–4) | [Xem](#loi-hay-gap) | |

**Kết quả của phase:**

| Route | Làm gì |
| --- | --- |
| `POST /api/auth/social/zalo { accessToken, phoneToken? }` | Đăng nhập. Có `phoneToken` thì lấy SĐT và **gộp với user SĐT có sẵn** (phase 3) |
| `POST /api/me/identities/zalo { accessToken }` | Liên kết Zalo vào tài khoản đang đăng nhập |
| `DELETE /api/me/identities/zalo` | Huỷ liên kết |

Phần lớn code đã có từ phase 2. Phase này chủ yếu là **viết 1 class `ZaloProvider` + thêm 1 dòng** ở `app.ts`, cộng với gộp tài khoản theo SĐT.

---

# PHẦN 1. HƯỚNG DẪN TỰ LÀM

Phần này **không có code đáp án**, chỉ mô tả. Mỗi file mở đầu bằng **File này để làm gì**. Mỗi hàm ghi `tên(tham số) → kiểu trả về`, rồi **Để làm gì** (dùng ở route / thao tác nào của user) và **Làm thế nào** (từng bước, gọi hàm nào). Bí quá thì mở [Phần 2](#p2-b9).

**Quy ước code:** mọi hàm viết dạng arrow function (`const f = () => {}`, method trong object `f: () => {}`, method trong class `f = () => {}`); giá trị chuỗi dùng ở nhiều chỗ khai báo bằng `enum` (mã lỗi `ErrorCode`, tên provider `ProviderName`...).

**Khái niệm dùng trong phase này:**

- **Zalo Mini App:** app nhỏ chạy bên trong ứng dụng Zalo (giống web, viết bằng `zmp-sdk`). User mở Mini App là đang đăng nhập Zalo sẵn, nên không cần gõ email/mật khẩu.
- **Access token của Zalo:** chuỗi Zalo cấp cho Mini App sau khi user cho phép (`getAccessToken()`). Cầm chuỗi này gọi được API của Zalo để hỏi "user này là ai". Khác với access token (JWT) của server mình ở phase 1.
- **Phone token:** chuỗi Zalo cấp khi user bấm "Cho phép" chia sẻ SĐT (`getPhoneNumber()`). Chuỗi này **không phải** SĐT. Server phải đem đi đổi lấy SĐT thật ở Zalo. Sống 2 phút, dùng được 1 lần.
- **Graph API:** API của Zalo ở `https://graph.zalo.me`. Server gọi để lấy profile (id, tên, avatar) và đổi phone token ra SĐT.
- **HMAC-SHA256:** băm 1 chuỗi **kèm 1 khoá bí mật**. Ai không có khoá thì không tạo ra được kết quả đúng. Zalo dùng nó để kiểm tra request đến từ server có secret của Mini App.
- **Provider / identity (nhắc lại phase 2):** mỗi cách đăng nhập bên ngoài (Google, Zalo) là 1 class `IdentityProvider`. Mỗi lần 1 user liên kết với 1 provider thì có 1 dòng trong bảng `identities` (`user_id`, `provider`, `provider_user_id`).

## Chuẩn bị

1. Vào mini.zalo.me tạo Mini App. Mở **Cài đặt**, copy **Secret key** → biến env `ZALO_MINI_APP_SECRET`.
   - Mini App có thể là **app khác** với app Zalo gắn Official Account dùng gửi ZNS ở phase 3 (`ZALO_APP_SECRET`). 2 secret khác nhau nên dùng 2 biến env riêng.
2. Muốn lấy SĐT: xin quyền **"Số điện thoại"** cho Mini App. Zalo phải duyệt quyền này thì `getPhoneNumber()` mới trả phone token.
3. Muốn lấy tên + avatar: từ `zmp-sdk` 2.35.0, client phải gọi `authorize({ scopes: ["scope.userInfo"] })` trước. Không có quyền này thì Graph API chỉ trả `id`, không có tên.

## Flow

```mermaid
sequenceDiagram
    participant M as Mini App
    participant S as Auth server
    participant Z as graph.zalo.me
    M->>M: authorize, lấy accessToken + phoneToken
    M->>S: POST /social/zalo { accessToken, phoneToken }
    S->>Z: GET /me (kèm appsecret_proof)
    Z-->>S: id, name, avatar
    S->>Z: GET /me/info (đổi phoneToken)
    Z-->>S: SĐT 849...
    S->>S: Tìm theo Zalo id → SĐT → tạo mới
    S-->>M: { user, tokens, isNewUser }
```

Đọc từng bước:

1. Mini App xin quyền, lấy `accessToken` (và `phoneToken` nếu user cho chia sẻ SĐT), gửi cả 2 lên server.
2. Server dùng `accessToken` hỏi Zalo: "token này của ai?" → Zalo trả `id`, `name`, `picture`.
3. Có `phoneToken` thì server đổi nó ra SĐT thật ở Zalo.
4. Server tìm user: đã từng đăng nhập Zalo này chưa → chưa thì có user nào mang SĐT này không → không thì tạo user mới.
5. Server tạo phiên (như phase 1) và trả `{ user, tokens, isNewUser }`.

**Phía client (tham khảo, chưa chạy thử trong guide này):**

```ts
import { authorize, getAccessToken, getPhoneNumber } from "zmp-sdk/apis";

await authorize({ scopes: ["scope.userInfo", "scope.userPhonenumber"] });
const accessToken = await getAccessToken();
const { token: phoneToken } = await getPhoneNumber(); // user từ chối thì không có token

const res = await fetch(`${API}/api/auth/social/zalo`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ accessToken, phoneToken }),
});
```

**Vì sao server phải tự gọi Graph API, không nhận thẳng `{ zaloId, name, phone }` từ client?** Code client chạy trên máy user, sửa được: ai cũng gửi được `{ zaloId: "id của người khác" }` để vào tài khoản người khác. Chỉ token do Zalo cấp mới chứng minh được danh tính, và server dùng token đó để **tự hỏi Zalo**.

**Thông tin API của Zalo (đã đối chiếu docs.zaloplatforms.com ngày 26/11/2026):**

| | Lấy profile | Đổi phone token ra SĐT |
| --- | --- | --- |
| URL | `GET https://graph.zalo.me/v2.0/me?fields=id,name,picture` | `GET https://graph.zalo.me/v2.0/me/info` |
| Header | `access_token`, `appsecret_proof` | `access_token`, `code` (= phone token), `secret_key` (= secret của Mini App) |
| Trả về khi đúng | `{ id, name, picture: { data: { url } }, error: 0 }` | `{ data: { number: "849..." }, error: 0 }` |

- `appsecret_proof` = HMAC-SHA256 của access token, khoá là secret của Mini App, dạng hex. **Bắt buộc từ 01/01/2024.** Kẻ gian trộm được access token của user cũng không gọi Graph API được, vì không có secret để tính `appsecret_proof`.
- Zalo báo lỗi bằng **HTTP 200** kèm field `error` khác 0 (ví dụ `{ "error": -501, "message": "Access token is invalid" }`). Không thể chỉ dựa vào HTTP status.
- Tài liệu Zalo không ghi rõ dạng body khi lỗi. Code xử lý theo hướng an toàn: `error` khác 0 **hoặc** thiếu `id` / `data` đều coi là token sai.

<a id="p1-b9"></a>

## Bước 9. Đăng nhập Zalo Mini App

[→ Code mẫu](#p2-b9)

**Mục tiêu:** làm xong bước này thì gọi được:

- `POST /api/auth/social/zalo` với body `{ "accessToken": "<từ getAccessToken()>", "phoneToken": "<từ getPhoneNumber(), không bắt buộc>" }` → `200`:

  ```json
  {
    "user": { "id": "...", "email": null, "phone": "84912345678", "name": "Lan", "avatarUrl": "https://...", "hasPassword": false, "...": "..." },
    "tokens": { "accessToken": "...", "refreshToken": "...", "expiresIn": 900 },
    "isNewUser": true
  }
  ```

- User đã đăng ký bằng SĐT + OTP (phase 3), sau đó mở Mini App và chia sẻ cùng SĐT → vào **đúng tài khoản cũ** (`isNewUser: false`), không tạo tài khoản thứ 2.
- `POST /api/me/identities/zalo { accessToken }` (liên kết Zalo vào tài khoản đang đăng nhập) và `DELETE /api/me/identities/zalo` (huỷ liên kết) chạy được luôn.

**Luồng trong server:**

```
POST /api/auth/social/zalo
  → authRouter (phase 2): service.loginWithProvider("zalo", req.body, clientInfo(req))
  → findProvider(providers, "zalo") → ZaloProvider                     (9.5 bật provider này)
  → ZaloProvider.authenticate(body) → ExternalProfile { providerUserId, name, avatarUrl, phone }   (9.3)
  → withTransaction: findOrCreateUser(profile, tx)                     (9.4 thêm bước gộp theo SĐT)
  → startSession(user) → { user, tokens, isNewUser }
```

### 9.1. env

**Để làm gì:** server cần secret của Mini App để tính `appsecret_proof` và đổi phone token ra SĐT.

| Biến | Giá trị dev | Khai báo zod | Ý nghĩa |
| --- | --- | --- | --- |
| `ZALO_MINI_APP_SECRET` | (trống) | `z.string().optional()` | Secret key của Mini App. **Bỏ trống = tắt login Zalo** |

- `.env.example`: thêm `ZALO_MINI_APP_SECRET=`, kèm comment `# Secret key của Zalo Mini App. Bỏ trống = tắt login Zalo`.
- `src/config/env.ts`: thêm `ZALO_MINI_APP_SECRET: z.string().optional()` vào `schema` (cạnh `ZALO_APP_ID`). Biến này không bắt buộc ở môi trường nào nên không thêm điều kiện vào `superRefine`.
- **Bỏ trống thì sao:** `defaultProviders()` (9.5) không tạo `ZaloProvider`, nên `POST /api/auth/social/zalo` trả `404 UNKNOWN_PROVIDER` (do `findProvider` ở phase 2 không tìm thấy provider tên `zalo`).

**`src/errors.ts`: thêm 2 phần tử vào `export enum ErrorCode`**

- **Để làm gì:** 2 mã lỗi mới của phase này. Mọi mã lỗi nằm chung 1 enum `ErrorCode` (phase 1). Code ném lỗi viết `ErrorCode.INVALID_PHONE_TOKEN` thay vì gõ chuỗi `"INVALID_PHONE_TOKEN"`: gõ sai tên thì TypeScript báo lỗi ngay, còn gõ sai chuỗi thì không ai biết cho tới khi client nhận mã lạ.
- **Làm thế nào:** thêm vào cuối enum:

  ```ts
  INVALID_PHONE_TOKEN = "INVALID_PHONE_TOKEN", // phone token Zalo sai / hết hạn -> 400
  PROVIDER_UNAVAILABLE = "PROVIDER_UNAVAILABLE", // không gọi được Zalo -> 503
  ```

  Client vẫn nhận chuỗi (`{ "error": { "code": "INVALID_PHONE_TOKEN" } }`), vì giá trị của phần tử enum chính là chuỗi đó.

### 9.2. `src/modules/auth/providers/identity-provider.ts`

**Sửa để làm gì:** provider cần một chỗ để trả SĐT về cho service. Thêm 1 field vào `ExternalProfile`:

- **`phone?: string`**: SĐT dạng `84xxxxxxxxx`. **Chỉ điền khi provider đã xác minh SĐT.** Zalo điền (SĐT gắn với tài khoản Zalo, Zalo đã xác minh); Google không điền.

File này còn có `export enum ProviderName { GOOGLE = "google", ZALO = "zalo" }` (phase 2) và interface `IdentityProvider { readonly name: ProviderName; authenticate: (body: unknown) => Promise<ExternalProfile> }`. Phase này không sửa 2 thứ đó. Vì `name` có kiểu `ProviderName` nên provider phải ghi `ProviderName.ZALO`; ghi chuỗi `"zalo"` thì TypeScript báo lỗi.

**Vì sao "chỉ khi đã xác minh":** service (9.4) dùng `phone` để gộp vào user có sẵn mang SĐT đó. Provider nào điền SĐT chưa xác minh thì kẻ gian khai SĐT của nạn nhân là vào được tài khoản nạn nhân.

### 9.3. `src/modules/auth/providers/zalo.provider.ts`

**File này để làm gì:** nhận body `{ accessToken, phoneToken? }` từ Mini App, tự gọi Graph API của Zalo để biết user là ai, rồi trả `ExternalProfile` chuẩn (cùng dạng với Google) cho service. Service không biết gì về Zalo.

```
authenticate(body)
  ├─ Body.parse(body)                                → { accessToken, phoneToken? }
  ├─ call(GRAPH/me?fields=id,name,picture, MeResponse, { access_token, appsecret_proof: proof(accessToken) })
  │     └─ error ≠ 0 hoặc không có id → 401 INVALID_PROVIDER_TOKEN
  ├─ có phoneToken: call(GRAPH/me/info, PhoneResponse, { access_token, code, secret_key })
  │     └─ error ≠ 0 hoặc không có data → 400 INVALID_PHONE_TOKEN
  │     └─ phone = normalizeVnPhone(data.number)
  └─ trả { provider: ProviderName.ZALO, providerUserId: id, name, avatarUrl, phone, emailVerified: false }

call(...) lỗi mạng / timeout / HTTP không 2xx / JSON sai schema → 503 PROVIDER_UNAVAILABLE
```

Đầu file import:

- `createHmac` từ `node:crypto` (tính `appsecret_proof`), `z` từ `zod`;
- `BadRequestError`, `ErrorCode`, `ServiceUnavailableError`, `UnauthorizedError` từ `@/errors`;
- `fetchJson` từ `@/lib/http` và `normalizeVnPhone` từ `@/lib/phone` (đã viết ở phase 3);
- `type ExternalProfile`, `type IdentityProvider`, `ProviderName` từ `./identity-provider` (`ProviderName` import thường, không `type`, vì dùng giá trị `ProviderName.ZALO`).

**Hằng và schema ở đầu file:**

- **`const GRAPH = "https://graph.zalo.me/v2.0"`**: gốc URL Graph API, 2 lần gọi đều nối thêm đường dẫn vào đây.

- **`const Body = z.object({ accessToken: z.string().min(1).max(2048), phoneToken: z.string().min(1).max(2048).optional() })`**
  - **Để làm gì:** kiểm tra body client gửi lên `POST /api/auth/social/zalo` (và `POST /api/me/identities/zalo`). Provider tự parse body vì mỗi provider cần field khác nhau (Google cần `idToken`, Zalo cần `accessToken`).
  - **Body hợp lệ:** `{ "accessToken": "abc..." }` hoặc `{ "accessToken": "abc...", "phoneToken": "xyz..." }`.
  - **Body sai:** `{}` hoặc `{ "accessToken": "" }` → `Body.parse` ném `ZodError` → `errorHandler` (phase 1) trả `422 VALIDATION_ERROR`, `details[0].path = "accessToken"`. Tối đa 2048 ký tự để chặn chuỗi quá dài.

- **`const MeResponse = z.object({ ... })`**: dạng body Zalo trả về ở `/me`. Mọi field đều **không bắt buộc**:
  - `id: z.string().optional()`, `name: z.string().optional()`;
  - `picture: z.object({ data: z.object({ url: z.string() }) }).nullish()`: ảnh nằm ở `picture.data.url`;
  - `error: z.number().optional()`, `message: z.string().optional()`.
  - **Vì sao không bắt buộc:** body lỗi (`{ error: -501, message: "..." }`) không có `id`. Nếu khai `id` bắt buộc thì zod ném lỗi ngay trong `call`, và `call` biến mọi lỗi thành `503` ("Zalo sập"), trong khi thật ra là token sai (`401`). Để mọi field không bắt buộc, rồi tự kiểm tra `error` / `id` sau.
  - **`.nullish()`** = cho phép **thiếu hoặc `null`**. Chỉ `.optional()` thì body có `picture: null` làm parse hỏng → `503`.

- **`const PhoneResponse = z.object({ ... })`**: dạng body ở `/me/info`:
  - `data: z.object({ number: z.union([z.string(), z.number()]).transform(String) }).nullish()`: SĐT ở `data.number`. Zalo lúc trả chuỗi `"84912345678"`, lúc trả số `84912345678`; `z.union` nhận cả 2 rồi `.transform(String)` đổi về chuỗi. Body lỗi có thể mang `data: null` nên dùng `.nullish()`.
  - `error: z.number().optional()`, `message: z.string().optional()`.
  - **Không dùng `z.coerce.string()`:** nó biến giá trị thiếu thành chữ `"undefined"` và cho qua.

**`export class ZaloProvider implements IdentityProvider`**

- `readonly name = ProviderName.ZALO`: `findProvider(providers, "zalo")` tìm provider theo tên này. Giá trị `"zalo"` khớp với `:provider` trên URL `/social/:provider`.
- Mọi method trong class viết dạng **arrow field** (`authenticate = async (body: unknown) => { ... }`), không viết `async authenticate(body) { ... }`. Interface khai `authenticate: (body: unknown) => Promise<ExternalProfile>` nên arrow field implement đúng.

**`constructor(private readonly config: { appSecret: string })`**

- **Để làm gì:** nhận secret của Mini App từ bên ngoài, không tự đọc `env` trong class. `app.ts` truyền `env.ZALO_MINI_APP_SECRET` (9.5); test truyền secret thử (`"mini-secret"`) để tự tính `appsecret_proof` mong đợi.
- `private readonly config` trong tham số = TypeScript tự tạo field `this.config`. Trong class dùng `this.config.appSecret`.

**`private proof = (accessToken: string)` → `string`**

- **Để làm gì:** tính `appsecret_proof` gửi kèm lần gọi `/me`. Zalo tự tính lại bằng secret nó giữ; 2 kết quả khớp thì Zalo tin request đến từ server của mình.
- **Làm thế nào:**

  ```ts
  private proof = (accessToken: string): string =>
    createHmac("sha256", this.config.appSecret).update(accessToken).digest("hex");
  ```

**`private call = async <T>(url: string, schema: z.ZodType<T>, headers: Record<string, string>)` → `Promise<T>`**

- **Để làm gì:** gọi Graph API (dùng cho cả `/me` và `/me/info`), và đổi **mọi** lỗi kỹ thuật thành `503 PROVIDER_UNAVAILABLE`. `<T>` = kiểu trả về đúng theo schema truyền vào (`MeResponse` thì ra kiểu của `MeResponse`).
- **Làm thế nào:**

  ```ts
  private call = async <T>(url: string, schema: z.ZodType<T>, headers: Record<string, string>): Promise<T> => {
    try {
      return await fetchJson(url, schema, { headers });
    } catch {
      throw new ServiceUnavailableError("Zalo is not reachable", ErrorCode.PROVIDER_UNAVAILABLE);
    }
  };
  ```

  `<T>` đặt ngay trước dấu `(` của arrow function.

  `fetchJson` (phase 3) ném lỗi khi mạng lỗi, quá 10 giây, HTTP không 2xx, hoặc JSON sai schema. Phải `return await` (không chỉ `return`) thì lỗi của Promise mới rơi vào `catch`.
- **Vì sao tách 401 và 503:** `401` = "token sai", client sẽ bắt đăng nhập lại. `503` = "Zalo đang có vấn đề", client chỉ cần thử lại sau. Gộp làm một thì Zalo chập chờn 1 phút là user bị đá ra màn đăng nhập.

**`authenticate = async (body: unknown)` → `Promise<ExternalProfile>`**

- **Để làm gì:** hàm duy nhất service gọi (`findProvider(...).authenticate(req.body)`). Nhận body thô từ Mini App, trả profile đã được Zalo xác nhận.
- **Lỗi:** body sai → `422`; access token sai → `401 INVALID_PROVIDER_TOKEN`; phone token sai / hết hạn → `400 INVALID_PHONE_TOKEN`; Zalo không phản hồi → `503 PROVIDER_UNAVAILABLE`.
- **Làm thế nào:**
  1. `const { accessToken, phoneToken } = Body.parse(body)`.
  2. Lấy profile:

     ```ts
     const me = await this.call(`${GRAPH}/me?fields=id,name,picture`, MeResponse, {
       access_token: accessToken,
       appsecret_proof: this.proof(accessToken),
     });
     ```

  3. `(me.error && me.error !== 0) || !me.id` → `throw new UnauthorizedError("Invalid Zalo token", ErrorCode.INVALID_PROVIDER_TOKEN)`.
  4. `let phone: string | undefined`. Nếu có `phoneToken`:
     - đổi phone token ra SĐT:

       ```ts
       const info = await this.call(`${GRAPH}/me/info`, PhoneResponse, {
         access_token: accessToken,
         code: phoneToken,
         secret_key: this.config.appSecret,
       });
       ```

     - `(info.error && info.error !== 0) || !info.data` → `throw new BadRequestError("Invalid or expired phone token", ErrorCode.INVALID_PHONE_TOKEN)`;
     - `phone = normalizeVnPhone(info.data.number) ?? undefined`. `normalizeVnPhone` trả `null` với số nước ngoài → bỏ qua SĐT nhưng **vẫn cho đăng nhập**.
  5. Trả:

     ```ts
     return {
       provider: ProviderName.ZALO,
       providerUserId: me.id,     // id theo TỪNG Mini App (xem Cạm bẫy)
       emailVerified: false,      // Zalo không cung cấp email
       name: me.name,
       avatarUrl: me.picture?.data.url,
       phone,
     };
     ```

     Không có field `email`.
- **Vì sao phone token sai trả `400`, không phải `401`:** access token vẫn đúng (user đúng là người đó), chỉ phone token hỏng (quá 2 phút hoặc đã dùng). Client chỉ cần gọi lại `getPhoneNumber()` rồi gửi lại, không phải đăng nhập lại.

### 9.4. `auth.service.ts`: `findOrCreateUser`

**Sửa để làm gì:** user đã đăng ký bằng SĐT + OTP ở phase 3, sau đó mở Mini App và chia sẻ cùng SĐT. Không sửa thì service không tìm thấy (chưa có identity `zalo`, Zalo không có email) và tạo **tài khoản thứ 2** cho cùng 1 người. Thêm bước "gộp theo SĐT", và lưu `phone` khi tạo user mới.

`loginWithProvider` (phase 2) gọi hàm này trong `withTransaction`, và nếu dính lỗi `23505` (2 request tạo cùng lúc) thì chạy lại 1 lần. Tham số và kiểu trả về không đổi.

**`private findOrCreateUser = async (p: ExternalProfile, tx: Db)` → `Promise<{ user: UserRow; isNewUser: boolean }>`**

- **Để làm gì:** từ profile Zalo/Google, tìm ra user của hệ thống mình, không có thì tạo. Sau phase 4 thử lần lượt 4 cách, gặp cách nào khớp thì dừng. Mọi câu SQL chạy trên `tx` (cùng 1 transaction).
- **Làm thế nào:**
  1. **Đã liên kết** (như phase 2): `const identity = await identitiesRepo.touch(p.provider, p.providerUserId, tx)`. Có `identity` và `usersRepo.findById(identity.user_id, tx)` ra user → `return { user, isNewUser: false }`.
  2. **Gộp theo email đã xác minh** (như phase 2, cho Google): `verifiedEmail = p.email && p.emailVerified ? p.email : undefined` → `usersRepo.findByEmail(verifiedEmail, tx)` ra `existing` thì: nếu `existing` chưa xác minh email → `usersRepo.updatePassword(existing.id, null, tx)`, `usersRepo.markEmailVerified(existing.id, tx)`, `sessionsRepo.revokeAllForUser(existing.id, undefined, tx)`; rồi `this.attachIdentity(existing.id, p, tx)`; đọc lại user bằng `findById`, `isNewUser: false`. Zalo không có email nên luôn bỏ qua bước này.
  3. **Gộp theo SĐT** ← MỚI (cho Zalo):

     ```ts
     const byPhone = p.phone ? await usersRepo.findByPhone(p.phone, tx) : undefined;
     if (byPhone) {
       await this.attachIdentity(byPhone.id, p, tx);
       return { user: byPhone, isNewUser: false };
     }
     ```

     **Không sửa** tên / avatar của `byPhone`: user đã tự đặt tên ở tài khoản cũ.
  4. **Tạo mới:** `usersRepo.create({ email: verifiedEmail ?? null, passwordHash: null, name: p.name?.trim() || verifiedEmail?.split("@")[0] || "Người dùng", avatarUrl: p.avatarUrl, emailVerified: verifiedEmail !== undefined, phone: p.phone }, tx)`. Field **`phone: p.phone`** là chỗ MỚI. Rồi `identitiesRepo.create({ userId: user.id, provider: p.provider, providerUserId: p.providerUserId, email: p.email }, tx)` → `isNewUser: true`.
- Sửa comment JSDoc của hàm thành 4 bước như trên. Các method khác của `AuthService` (từ phase 1–3) đã ở dạng arrow field và dùng enum (`TokenPurpose.VERIFY_EMAIL`, `OtpPurpose.LOGIN`, `ErrorCode...`); phase này không đổi. `usersRepo.findByPhone` và field `phone` của `usersRepo.create` đã có từ phase 3.
- **Vì sao gộp theo SĐT an toàn:** `users.phone` chỉ chứa số **đã xác minh** (bằng OTP ở phase 3, hoặc do Zalo xác nhận), và `p.phone` cũng do Zalo xác nhận. Hai bên đều đã chứng minh sở hữu SĐT. Khác email ở phase 2: không có trường hợp "SĐT chưa xác minh".

**`private attachIdentity = async (userId: string, p: ExternalProfile, tx: Db)` → `Promise<void>`** (đã có từ phase 2, giờ bước 3 cũng gọi)

- **Để làm gì:** gắn tài khoản Zalo/Google vào 1 user **có sẵn** (gộp theo email hoặc SĐT), tức là thêm 1 dòng `identities`. Chặn trường hợp user đó đã gắn 1 tài khoản **khác** cùng provider.
- **Làm thế nào:**
  1. `const linked = await identitiesRepo.listForUser(userId, tx)`.
  2. `linked.some((i) => i.provider === p.provider)` → ném `ConflictError` (`409`), message `` `Already linked another ${p.provider} account` ``, code `ErrorCode.PROVIDER_ALREADY_LINKED`.
  3. Không thì `identitiesRepo.create({ userId, provider: p.provider, providerUserId: p.providerUserId, email: p.email }, tx)`.
- **Vì sao phải kiểm tra trước:** bảng `identities` có `UNIQUE (user_id, provider)` (1 user chỉ gắn 1 tài khoản mỗi provider). Không kiểm tra thì `create` dính lỗi `23505`; `loginWithProvider` tưởng là 2 request đua nhau nên chạy lại, lần 2 vẫn dính, lỗi bay ra thành **500**. Với Zalo chuyện này **hay xảy ra thật**: id Zalo khác nhau theo từng Mini App (đổi Mini App là id mới), hoặc 1 tài khoản Zalo khác cũng mang SĐT đó. Ném lỗi trong transaction nên mọi thay đổi trước đó (kể cả xoá mật khẩu ở bước 2) đều bị rollback (huỷ hết).

### 9.5. `app.ts`

**Sửa để làm gì:** bật `ZaloProvider` khi có `ZALO_MINI_APP_SECRET`. Đây là chỗ duy nhất tạo `ZaloProvider`.

**`const defaultProviders = ()` → `IdentityProvider[]`** (sửa)

- **Để làm gì:** tạo danh sách provider từ env lúc app khởi động. `createApp` dùng danh sách này khi test không truyền `providers` riêng.
- **Làm thế nào:** import `ZaloProvider` từ `./modules/auth/providers/zalo.provider`, thêm nhánh sau nhánh Google:

  ```ts
  const defaultProviders = (): IdentityProvider[] => {
    const list: IdentityProvider[] = [];
    if (env.GOOGLE_CLIENT_IDS.length > 0) list.push(new GoogleProvider(env.GOOGLE_CLIENT_IDS));
    if (env.ZALO_MINI_APP_SECRET) {
      list.push(new ZaloProvider({ appSecret: env.ZALO_MINI_APP_SECRET }));
    }
    return list;
  };
  ```

  `const` không được dùng trước dòng khai báo (khác `function`), nên giữ `defaultProviders` ở **trên** `createApp`.

**Vì sao route `/social/zalo` chạy được mà không cần viết route mới:** route `POST /social/:provider` và `POST /me/identities/:provider` (phase 2) lấy tên provider từ URL rồi gọi `findProvider(providers, name)`. Có `ZaloProvider` trong danh sách là `/social/zalo` chạy. `DELETE /me/identities/:provider` kiểm tra tên bằng `providerParam = z.object({ provider: z.enum(ProviderName) })` (phase 2), và `ProviderName.ZALO` đã có từ phase 2. Phase này không có migration mới.

**Cạm bẫy:**

- **Zalo user id là id theo từng Mini App.** Cùng 1 người dùng 2 Mini App khác nhau thì có 2 id khác nhau. Đổi sang Mini App khác (hoặc chạy 2 Mini App chung 1 server) thì user không khớp id cũ. Bước 3 ở 9.4 chỉ nối được khi user đó **chưa có** identity `zalo` nào; có rồi thì `attachIdentity` trả `409 PROVIDER_ALREADY_LINKED`. Client nên báo "SĐT này đã gắn với tài khoản Zalo khác". Gộp 2 tài khoản là tính năng chưa làm.
- Quên `appsecret_proof` → Zalo từ chối. Tính bằng secret sai (secret của app OA thay vì của Mini App) → cũng bị từ chối, server trả `401`.
- Phone token sống **2 phút** và chỉ dùng được 1 lần. Client lấy token xong phải gửi ngay; gửi lại cùng token → `INVALID_PHONE_TOKEN`.
- Không có quyền `scope.userInfo` → Graph chỉ trả `id`, `name` trống. Code đã có tên mặc định `"Người dùng"`.
- Liên kết Zalo khi đang đăng nhập (`POST /me/identities/zalo`) **không** lưu SĐT từ Zalo vào tài khoản. Muốn gắn SĐT thì dùng luồng OTP của phase 3. Chỉ lúc **tạo user mới** thì SĐT từ Zalo mới được lưu.

**Test:**

**`tests/helpers.ts`:**

- `FakeProvider.authenticate(body)`: lấy key từ `body.idToken` (Google), không có thì từ `body.accessToken` (Zalo): `const key = b?.idToken ?? b?.accessToken ?? ""`. Key chưa đăng ký trong `profiles` → `401 INVALID_PROVIDER_TOKEN` như cũ.
- `testApp(overrides)`: tạo thêm `const zalo = new FakeProvider(ProviderName.ZALO)`, truyền `providers: [google, zalo]` vào `createApp`, trả thêm `zalo` để test đăng ký profile giả.

**`tests/zalo-provider.test.ts`** (unit test cho `ZaloProvider`, không cần DB, giả `fetch` bằng `vi.spyOn(globalThis, "fetch")`). Helper:

- Mọi helper viết dạng `const ten = (...) => ...`.
- `json(body)`: tạo `new Response(JSON.stringify(body), { status: 200 })`.
- `provider = new ZaloProvider({ appSecret: "mini-secret" })`.
- `headersOf(call)`: lấy header của 1 lần gọi `fetch`.
- `mockGraph(me, phone?)`: giả `fetch`, URL có `/me/info` thì trả `phone`, còn lại trả `me`.

| Ca | Mong đợi |
| --- | --- |
| `/me` trả `id`, `name`, `picture` | Profile đúng, `phone: undefined`. Lần gọi đầu đúng URL `/me?fields=id,name,picture`, header `access_token` + `appsecret_proof` = HMAC của `"at"` với `"mini-secret"` |
| Có `phoneToken`, `/me/info` trả `data.number` | `phone = "84912345678"`; lần gọi thứ 2 có header `access_token`, `code`, `secret_key` |
| `/me` trả `error: -501` | `401 INVALID_PROVIDER_TOKEN` |
| `/me/info` trả `error: -201` | `INVALID_PHONE_TOKEN` |
| `fetch` reject (mất mạng) | `503 PROVIDER_UNAVAILABLE` |

**`tests/zalo.test.ts`** (test cả route + DB). `beforeEach` đăng ký sẵn 2 profile giả: `zalo.profiles.set("at-with-phone", { providerUserId: "z-1", name: "Lan", phone: "84912345678", emailVerified: false })` và `"at-no-phone"` (`z-2`, `Minh`). Helper `zaloLogin(accessToken)` gọi `POST /api/auth/social/zalo` với `{ accessToken }`.

| Ca | Mong đợi |
| --- | --- |
| Lần đầu, có SĐT | `200`, `isNewUser: true`, user `{ name: "Lan", phone, email: null }` |
| Không chia sẻ SĐT | `phone: null` |
| Đăng nhập lần 2 | Cùng `user.id`, `isNewUser: false` |
| Đăng ký bằng SĐT + OTP trước, rồi đăng nhập Zalo cùng SĐT | **Cùng user**, `isNewUser: false`; `GET /api/me` có `identities` = `[ProviderName.ZALO]` (tức `["zalo"]`) |
| Đăng nhập Zalo `z-1` (SĐT P), rồi tài khoản Zalo khác `z-3` cũng SĐT P | `409 PROVIDER_ALREADY_LINKED` |
| User email liên kết Zalo (`POST /api/me/identities/zalo` → `200`), rồi đăng nhập Zalo | Ra đúng user email đó |
| User chỉ có Zalo + SĐT: gỡ Zalo, rồi gỡ SĐT (`DELETE /api/me/phone`) | Gỡ Zalo `204`; gỡ SĐT `LAST_LOGIN_METHOD` |
| Token lạ | `401` |

**Thử với Zalo thật:** điền `ZALO_MINI_APP_SECRET`, chạy Mini App bằng `zmp start`. Mini App phải gọi được tới server nên server cần URL https công khai (deploy lên VPS, hoặc dùng tunnel như `cloudflared`). Bấm đăng nhập và xem log server.

---

<a id="them-provider"></a>

# ★ CÁCH THÊM CÁCH ĐĂNG NHẬP MỚI

**Để làm gì:** sau này cần thêm Apple, Facebook... thì chỉ viết 1 class provider mới + bật nó trong `app.ts`. Service, route và logic gộp tài khoản đã viết chung cho mọi provider qua interface `IdentityProvider`, nên **không phải sửa**. Ví dụ dưới là **Apple**.

**1. Thêm tên provider**

- `identity-provider.ts`: thêm 1 phần tử vào enum: `export enum ProviderName { GOOGLE = "google", ZALO = "zalo", APPLE = "apple" }`.
- `me.routes.ts` **không phải sửa**: `providerParam` khai `z.enum(ProviderName)` nên tự nhận thêm `"apple"`, `DELETE /me/identities/apple` chạy luôn. Đây là lợi ích của enum: tên provider chỉ khai 1 chỗ.

**2. Viết `src/modules/auth/providers/apple.provider.ts`**

Class implement `IdentityProvider`: có `name`, và arrow field `authenticate` tự parse body, tự xác minh token với Apple, trả `ExternalProfile`:

```ts
export class AppleProvider implements IdentityProvider {
  readonly name = ProviderName.APPLE;

  constructor(private readonly clientId: string) {}

  authenticate = async (body: unknown): Promise<ExternalProfile> => {
    const { idToken } = z.object({ idToken: z.string().min(1).max(4096) }).parse(body);
    // verifyAppleIdToken: tự viết bằng thư viện jose (tải JWKS của Apple, kiểm tra aud/iss/exp).
    const payload = await verifyAppleIdToken(idToken, this.clientId); // ném lỗi -> bọc thành 401
    return {
      provider: ProviderName.APPLE,
      providerUserId: payload.sub,
      email: payload.email?.toLowerCase(),
      emailVerified: payload.email_verified === true || payload.email_verified === "true",
      name: undefined, // Apple chỉ gửi tên ở lần đăng nhập đầu, qua client
    };
  };
}
```

**3. Thêm env và bật provider**

- `APPLE_CLIENT_ID` vào `.env.example` và `src/config/env.ts` (`z.string().optional()`), giống `ZALO_MINI_APP_SECRET`.
- Thêm 1 nhánh vào `defaultProviders()` ở `app.ts`:

  ```ts
  if (env.APPLE_CLIENT_ID) list.push(new AppleProvider(env.APPLE_CLIENT_ID));
  ```

**4. Viết test**

- Unit test cho provider: theo mẫu `google-provider.test.ts` (provider dùng thư viện verify token) hoặc `zalo-provider.test.ts` (provider gọi HTTP, giả `fetch`). Kiểm tra: profile đúng, token sai ra `401`.
- Test luồng route: thêm `new FakeProvider(ProviderName.APPLE)` vào `providers` của `testApp()` trong `tests/helpers.ts`.

**Checklist cho provider mới** (sai 1 điểm là có lỗ hổng chiếm tài khoản hoặc lỗi khó hiểu):

- [ ] `providerUserId` là id **không đổi** của user bên provider (`sub`), không dùng email (email đổi được). Nếu id đổi theo app (như Zalo), user đổi app sẽ bị gộp theo email / SĐT vào tài khoản đã có identity cùng provider → `attachIdentity` trả `409 PROVIDER_ALREADY_LINKED`.
- [ ] `emailVerified` chỉ `true` khi provider **xác nhận rõ ràng** email thuộc về user. Service gộp tài khoản theo email đã xác minh.
- [ ] `phone` chỉ điền khi provider đã xác minh SĐT. Service gộp tài khoản theo SĐT.
- [ ] Token sai → `UnauthorizedError` với `ErrorCode.INVALID_PROVIDER_TOKEN` (`401`); provider không phản hồi → `ServiceUnavailableError` với `ErrorCode.PROVIDER_UNAVAILABLE` (`503`), như `call` của `ZaloProvider`. Dùng mã có sẵn trong `ErrorCode`, cần mã mới thì thêm vào enum, không gõ chuỗi.
- [ ] Kiểm tra `audience` / `client_id` trong token: token cấp cho app khác phải bị từ chối. Không thì app khác (của kẻ gian) lấy token của user rồi đăng nhập vào server mình.
- [ ] Secret để trong env, không viết thẳng vào code.

---

<a id="mo-rong"></a>

# MỞ RỘNG SAU (CHƯA LÀM)

Những tính năng guide chưa làm, kèm lúc nào thì cần và gợi ý cách làm:

| Ý tưởng | Khi nào cần | Gợi ý |
| --- | --- | --- |
| Thu hồi access token ngay lập tức | Không chấp nhận việc access token còn dùng được tới 15 phút sau khi đăng xuất / đổi mật khẩu / bị khoá | `requireAuth` kiểm tra thêm `sessions.revoked_at` (cache Redis vài giây cho đỡ tra DB), hoặc giảm hạn access token xuống 5 phút |
| Khoá tài khoản (ban) | Admin cần chặn user | Cột `users.disabled_at`. `startSession` và `refreshSession` từ chối user bị khoá, đồng thời thu hồi mọi phiên |
| Thêm / đổi email | User SĐT/Zalo muốn có email để đặt mật khẩu | `POST /me/email { email }` → gửi link tới email **mới** → bấm link mới ghi vào `users.email` |
| Hạn tối đa của phiên | Không muốn phiên sống mãi nhờ refresh liên tục | Thêm cột `sessions.absolute_expires_at` (ví dụ 90 ngày từ lúc đăng nhập), `rotate` không được dời hạn vượt mốc này |
| Thời gian ân hạn khi refresh | Mạng chập chờn: client gửi refresh, server xoay xong nhưng client không nhận được response → lần sau gửi token cũ → bị coi là dùng lại, đăng xuất | Lưu thêm `prev_token_hash` + `rotated_at`. Token cũ được dùng lại trong 10 giây thì trả lại đúng cặp token mới, không coi là dùng lại |
| Rate limit dùng chung nhiều instance | Chạy nhiều hơn 1 container (mỗi container đang đếm riêng trong RAM) | `rate-limit-redis` làm store cho `express-rate-limit` |
| Giới hạn đăng nhập sai theo tài khoản | Kẻ gian đổi IP liên tục để dò mật khẩu 1 tài khoản (rate limit theo IP không chặn được) | Đếm số lần sai theo email trong Redis/DB, quá 10 lần thì khoá 15 phút |
| Hàng đợi gửi email / OTP | Cần thử lại khi SMTP/ZNS lỗi (hiện gửi lỗi là mất, chỉ có log) | Bảng `outbox` + worker chạy nền, hoặc thư viện pg-boss / BullMQ |
| OTP dự phòng qua SMS | SĐT không có Zalo (ZNS lỗi `-118`) | Viết `SmsOtpSender implements OtpSender` (eSMS, SpeedSMS...) và `FallbackOtpSender` thử ZNS trước, lỗi `-118` thì gửi SMS |
| Xác thực 2 lớp (2FA / TOTP) | Tài khoản admin | Thư viện `otplib`, cột `users.totp_secret`. Login đúng mật khẩu thì trả `mfa_required` thay vì token, nhập đúng mã 6 số mới cấp token |
| Passkey (WebAuthn) | Đăng nhập không cần mật khẩu trên web (vân tay, Face ID) | `@simplewebauthn/server`, bảng `passkeys` |
| Ghi nhật ký bảo mật | Muốn tra cứu "ai đăng nhập lúc nào, từ đâu" | Bảng `auth_events` (login, đăng nhập sai, dùng lại refresh token, đổi mật khẩu...) |
| Dọn dữ liệu cũ | Bảng `sessions`, `otp_codes`, `user_tokens` phình to | Cron hằng ngày xoá dòng hết hạn hoặc đã dùng quá 30 ngày |
| Swagger / OpenAPI | Team frontend cần tài liệu API | `zod-to-openapi` sinh tài liệu từ các schema zod có sẵn (giống `mini-app-server`) |

---

<a id="loi-hay-gap"></a>

# LỖI HAY GẶP (PHASE 2–4)

| Triệu chứng | Nguyên nhân | Sửa |
| --- | --- | --- |
| TypeScript báo `Type '"zalo"' is not assignable to type 'ProviderName'` | Ghi chuỗi `"zalo"` ở chỗ cần kiểu `ProviderName` (`name`, `provider` của profile, `new FakeProvider(...)`) | Dùng `ProviderName.ZALO`. Tương tự mã lỗi: dùng `ErrorCode.X`, không gõ chuỗi |
| `/social/google` luôn trả `404 UNKNOWN_PROVIDER` | `GOOGLE_CLIENT_IDS` trống nên `defaultProviders()` không tạo `GoogleProvider` | Điền client ID, restart server |
| Google luôn trả `401` | Client ID ở web khác với `GOOGLE_CLIENT_IDS` (sai `aud`), hoặc server không ra được internet để tải khoá của Google | Dán token vào jwt.io xem `aud`; kiểm tra mạng của server |
| Nút Google lỗi `disallowed_useragent` | Google chặn đăng nhập trong webview (Zalo Mini App là webview) | Trong Mini App dùng đăng nhập Zalo hoặc SĐT |
| Không nhận được OTP (dev) | `OTP_SENDER=console`: mã chỉ in ra log, không gửi đi | Tìm field `otp` trong log server |
| Server không khởi động: `Production không được in OTP ra log` | `NODE_ENV=production` + `OTP_SENDER=console` | Đặt `OTP_SENDER=zns` và điền các biến Zalo |
| ZNS `-124` liên tục, refresh cũng lỗi | Refresh token của OA đã bị dùng ở chỗ khác (2 môi trường dùng chung, hoặc xoá DB rồi dùng lại token cũ trong env) | Cấp quyền lại cho app, lấy refresh token mới, xoá dòng trong `zalo_oa_tokens`, đặt token mới vào env |
| ZNS `-118` | SĐT không dùng Zalo | Báo user / dự phòng SMS (xem Mở rộng sau) |
| ZNS `-133` vào ban đêm | Zalo cấm gửi 22:00–07:00 | Hỏi lại Zalo về ngoại lệ cho template OTP |
| `OTP_INVALID` dù nhập đúng mã | Mã đã bị thay bằng mã mới (bấm "gửi lại"), hoặc đã nhập sai 5 lần, hoặc quá 5 phút | Xin mã mới |
| `/social/zalo` trả `401` dù token mới lấy | Sai `ZALO_MINI_APP_SECRET` (dùng secret của app OA) → `appsecret_proof` sai | Dùng Secret key của **Mini App** |
| `INVALID_PHONE_TOKEN` | Phone token quá 2 phút hoặc đã dùng | Client gọi `getPhoneNumber()` ngay trước khi gửi |
| `/social/zalo` trả `409 PROVIDER_ALREADY_LINKED` | SĐT từ Zalo trùng user đã liên kết 1 tài khoản Zalo **khác** (đổi Mini App nên id Zalo mới, hoặc 2 tài khoản Zalo cùng SĐT) | Dùng đúng Mini App cũ; hoặc user vào tài khoản cũ, gỡ Zalo (`DELETE /api/me/identities/zalo`) rồi đăng nhập lại. Gộp 2 tài khoản là tính năng chưa làm |
| `/social/google` trả `409 PROVIDER_ALREADY_LINKED` | Email Google trùng user đã liên kết 1 tài khoản Google **khác** | User vào tài khoản đó, gỡ Google cũ rồi đăng nhập lại |
| Cùng 1 người, 2 tài khoản | Đăng nhập Zalo **không** chia sẻ SĐT, lần khác đăng nhập SĐT + OTP | User vào tài khoản Zalo → gắn SĐT qua `/me/phone/otp`. SĐT đã thuộc tài khoản kia thì báo `PHONE_IN_USE`; gộp 2 tài khoản là tính năng chưa làm |

---

# PHẦN 2. CODE ĐÁP ÁN

Chỉ liệt kê file **mới hoặc có sửa**, nội dung là **cả file** tại cuối bước. Test được thu gọn, bấm để mở.

<a id="p2-b9"></a>

## Bước 9. Đăng nhập Zalo Mini App

Thứ tự viết: `.env.example` → `src/errors.ts` → `src/config/env.ts` → `src/modules/auth/providers/identity-provider.ts` → `src/modules/auth/providers/zalo.provider.ts` → `src/modules/auth/auth.service.ts` → `src/app.ts`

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
# Phase 4. Secret key của Zalo Mini App (mini.zalo.me > app > Cài đặt). Bỏ trống = tắt login Zalo.
ZALO_MINI_APP_SECRET=
```

**`src/errors.ts`** (chỉ thêm 2 phần tử vào cuối `enum ErrorCode`, phần còn lại của file giữ như phase 3)

```ts
export enum ErrorCode {
  // ...các mã của phase 1–3...
  INVALID_PHONE_TOKEN = "INVALID_PHONE_TOKEN", // phone token Zalo sai / hết hạn -> 400
  PROVIDER_UNAVAILABLE = "PROVIDER_UNAVAILABLE", // không gọi được Zalo -> 503
}
```

**`src/config/env.ts`**

```ts
import { z } from "zod";

/**
 * Cách gửi OTP (phase 3). Khai báo ngay trong env.ts: file này không được import
 * file nào khác có dùng `env` (sẽ thành vòng lặp import).
 */
export enum OtpSenderKind {
  CONSOLE = "console", // in mã ra log (dev)
  ZNS = "zns", // gửi qua Zalo ZNS (prod)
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
    ZALO_MINI_APP_SECRET: z.string().optional(),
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

**`src/modules/auth/providers/identity-provider.ts`**

```ts
import { ErrorCode, NotFoundError } from "@/errors";

/** Tên các cách đăng nhập bên ngoài. Trùng với `:provider` trên URL và cột `identities.provider`. */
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
  phone?: string; // 84xxxxxxxxx, CHỈ điền khi provider đã xác minh SĐT (Zalo)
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

**`src/modules/auth/providers/zalo.provider.ts`**

```ts
import { createHmac } from "node:crypto";
import { z } from "zod";
import { BadRequestError, ErrorCode, ServiceUnavailableError, UnauthorizedError } from "@/errors";
import { fetchJson } from "@/lib/http";
import { normalizeVnPhone } from "@/lib/phone";
import { type ExternalProfile, type IdentityProvider, ProviderName } from "./identity-provider";

const GRAPH = "https://graph.zalo.me/v2.0";

const Body = z.object({
  accessToken: z.string().min(1).max(2048), // từ getAccessToken() của zmp-sdk
  phoneToken: z.string().min(1).max(2048).optional(), // từ getPhoneNumber(), sống 2 phút, dùng 1 lần
});

// Zalo trả HTTP 200 kể cả khi lỗi; lỗi nằm ở field `error` (khác 0).
const MeResponse = z.object({
  id: z.string().optional(),
  name: z.string().optional(),
  picture: z.object({ data: z.object({ url: z.string() }) }).nullish(),
  error: z.number().optional(),
  message: z.string().optional(),
});

const PhoneResponse = z.object({
  // Body lỗi có thể mang `data: null`. `number` có lúc là số, có lúc là chuỗi.
  data: z.object({ number: z.union([z.string(), z.number()]).transform(String) }).nullish(),
  error: z.number().optional(),
  message: z.string().optional(),
});

/**
 * Đăng nhập trong Zalo Mini App. Client gửi access token (và phone token nếu user cho phép).
 * Server tự gọi Graph API của Zalo để biết user là ai. Không tin bất kỳ id/tên/SĐT nào client gửi.
 */
export class ZaloProvider implements IdentityProvider {
  readonly name = ProviderName.ZALO;

  constructor(private readonly config: { appSecret: string }) {}

  authenticate = async (body: unknown): Promise<ExternalProfile> => {
    const { accessToken, phoneToken } = Body.parse(body);

    const me = await this.call(
      `${GRAPH}/me?fields=id,name,picture`,
      MeResponse,
      // Bắt buộc từ 2024: chứng minh request đến từ server giữ secret của app.
      { access_token: accessToken, appsecret_proof: this.proof(accessToken) },
    );
    if ((me.error && me.error !== 0) || !me.id) {
      throw new UnauthorizedError("Invalid Zalo token", ErrorCode.INVALID_PROVIDER_TOKEN);
    }

    let phone: string | undefined;
    if (phoneToken) {
      const info = await this.call(`${GRAPH}/me/info`, PhoneResponse, {
        access_token: accessToken,
        code: phoneToken,
        secret_key: this.config.appSecret,
      });
      if ((info.error && info.error !== 0) || !info.data) {
        throw new BadRequestError("Invalid or expired phone token", ErrorCode.INVALID_PHONE_TOKEN);
      }
      // Zalo trả dạng 84xxxxxxxxx. Số nước ngoài thì bỏ qua SĐT, vẫn cho đăng nhập.
      phone = normalizeVnPhone(info.data.number) ?? undefined;
    }

    return {
      provider: ProviderName.ZALO,
      providerUserId: me.id, // id theo TỪNG app: cùng 1 người nhưng app khác thì id khác
      emailVerified: false, // Zalo không cung cấp email
      name: me.name,
      avatarUrl: me.picture?.data.url,
      phone,
    };
  };

  private proof = (accessToken: string): string =>
    createHmac("sha256", this.config.appSecret).update(accessToken).digest("hex");

  /** Lỗi mạng / Zalo sập -> 503 (khác với token sai -> 401). */
  private call = async <T>(
    url: string,
    schema: z.ZodType<T>,
    headers: Record<string, string>,
  ): Promise<T> => {
    try {
      return await fetchJson(url, schema, { headers });
    } catch {
      throw new ServiceUnavailableError("Zalo is not reachable", ErrorCode.PROVIDER_UNAVAILABLE);
    }
  };
}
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
   * 3. SĐT (đã được provider xác minh) trùng user có sẵn -> liên kết vào user đó.
   * 4. Không thì tạo user mới.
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

    // SĐT do provider xác nhận (Zalo) trùng user đã có -> gộp. users.phone luôn là số đã xác minh.
    const byPhone = p.phone ? await usersRepo.findByPhone(p.phone, tx) : undefined;
    if (byPhone) {
      await this.attachIdentity(byPhone.id, p, tx);
      return { user: byPhone, isNewUser: false };
    }

    // Email chưa xác minh thì không lưu vào users.email (vẫn lưu ở identity để hiển thị).
    const user = await usersRepo.create(
      {
        email: verifiedEmail ?? null,
        passwordHash: null,
        name: p.name?.trim() || verifiedEmail?.split("@")[0] || "Người dùng",
        avatarUrl: p.avatarUrl,
        emailVerified: verifiedEmail !== undefined,
        phone: p.phone,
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
import { ZaloProvider } from "./modules/auth/providers/zalo.provider";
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
  if (env.ZALO_MINI_APP_SECRET) {
    list.push(new ZaloProvider({ appSecret: env.ZALO_MINI_APP_SECRET }));
  }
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
 * Provider giả: client gửi `{ idToken: "<key>" }` (Google) hoặc `{ accessToken: "<key>" }` (Zalo), trả profile đã đăng ký sẵn cho key đó.
 * Key lạ -> 401 như token sai.
 */
export class FakeProvider implements IdentityProvider {
  readonly profiles = new Map<string, Omit<ExternalProfile, "provider">>();

  constructor(readonly name: ProviderName) {}

  authenticate = async (body: unknown): Promise<ExternalProfile> => {
    const b = body as { idToken?: string; accessToken?: string };
    const key = b?.idToken ?? b?.accessToken ?? "";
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
  const zalo = new FakeProvider(ProviderName.ZALO);
  const otp = new FakeOtpSender();
  const app = createApp({ mailer, providers: [google, zalo], otpSender: otp, ...overrides });
  return { app, mailer, google, zalo, otp };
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
  await pool.query("UPDATE users SET role = 'admin' WHERE id = $1", [u.user.id]);
  const res = await request(app)
    .post("/api/auth/refresh")
    .send({ refreshToken: u.tokens.refreshToken });
  return `Bearer ${res.body.tokens.accessToken}`;
};
```

</details>

<details><summary><code>tests/zalo-provider.test.ts</code></summary>

```ts
import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorCode } from "@/errors";
import { ProviderName } from "@/modules/auth/providers/identity-provider";
import { ZaloProvider } from "@/modules/auth/providers/zalo.provider";

afterEach(() => vi.restoreAllMocks());

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const provider = new ZaloProvider({ appSecret: "mini-secret" });
const headersOf = (call: unknown[]) => (call[1] as RequestInit).headers as Record<string, string>;

const mockGraph = (me: object, phone?: object) =>
  vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (url) => json(String(url).includes("/me/info") ? phone : me));

describe("ZaloProvider", () => {
  it("lấy id/tên/avatar, gửi đúng appsecret_proof", async () => {
    const f = mockGraph({
      id: "z-1",
      name: "Lan",
      picture: { data: { url: "https://s120/a.jpg" } },
      error: 0,
    });
    const p = await provider.authenticate({ accessToken: "at" });
    expect(p).toEqual({
      provider: ProviderName.ZALO,
      providerUserId: "z-1",
      emailVerified: false,
      name: "Lan",
      avatarUrl: "https://s120/a.jpg",
      phone: undefined,
    });
    const [url] = f.mock.calls[0] as [string];
    expect(url).toBe("https://graph.zalo.me/v2.0/me?fields=id,name,picture");
    expect(headersOf(f.mock.calls[0] as unknown[])).toEqual({
      access_token: "at",
      appsecret_proof: createHmac("sha256", "mini-secret").update("at").digest("hex"),
    });
  });

  it("có phoneToken -> đổi ra SĐT, gửi code + secret_key", async () => {
    const f = mockGraph({ id: "z-1", error: 0 }, { data: { number: "84912345678" }, error: 0 });
    const p = await provider.authenticate({ accessToken: "at", phoneToken: "pt" });
    expect(p.phone).toBe("84912345678");
    expect(headersOf(f.mock.calls[1] as unknown[])).toEqual({
      access_token: "at",
      code: "pt",
      secret_key: "mini-secret",
    });
  });

  it("access token sai -> 401", async () => {
    mockGraph({ error: -501, message: "Access token is invalid" });
    await expect(provider.authenticate({ accessToken: "bad" })).rejects.toMatchObject({
      statusCode: 401,
      code: ErrorCode.INVALID_PROVIDER_TOKEN,
    });
  });

  it("phone token hết hạn -> 400 INVALID_PHONE_TOKEN", async () => {
    mockGraph({ id: "z-1", error: 0 }, { error: -201, message: "expired" });
    await expect(
      provider.authenticate({ accessToken: "at", phoneToken: "old" }),
    ).rejects.toMatchObject({
      code: ErrorCode.INVALID_PHONE_TOKEN,
    });
  });

  it("Zalo không phản hồi -> 503", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    await expect(provider.authenticate({ accessToken: "at" })).rejects.toMatchObject({
      statusCode: 503,
      code: ErrorCode.PROVIDER_UNAVAILABLE,
    });
  });
});
```

</details>

<details><summary><code>tests/zalo.test.ts</code></summary>

```ts
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { migrate } from "@/db/migrate";
import { pool } from "@/db/pool";
import { ErrorCode } from "@/errors";
import { ProviderName } from "@/modules/auth/providers/identity-provider";
import { registerUser, resetDb, testApp } from "./helpers";

const { app, zalo, otp } = testApp();
const PHONE = "84912345678";
beforeAll(() => migrate());
beforeEach(async () => {
  await resetDb();
  zalo.profiles.clear();
  // Có SĐT = user bấm "Cho phép" chia sẻ SĐT trong Mini App.
  zalo.profiles.set("at-with-phone", {
    providerUserId: "z-1",
    emailVerified: false,
    name: "Lan",
    phone: PHONE,
  });
  zalo.profiles.set("at-no-phone", { providerUserId: "z-2", emailVerified: false, name: "Minh" });
});
afterAll(() => pool.end());

const zaloLogin = (accessToken: string) =>
  request(app).post("/api/auth/social/zalo").send({ accessToken });

describe("đăng nhập Zalo Mini App", () => {
  it("lần đầu có SĐT -> user mới có phone, không có email", async () => {
    const res = await zaloLogin("at-with-phone");
    expect(res.status).toBe(200);
    expect(res.body.isNewUser).toBe(true);
    expect(res.body.user).toMatchObject({ name: "Lan", phone: PHONE, email: null });
  });

  it("không chia sẻ SĐT -> vẫn đăng nhập được, phone = null", async () => {
    const res = await zaloLogin("at-no-phone");
    expect(res.body.user).toMatchObject({ name: "Minh", phone: null });
  });

  it("lần sau -> cùng user", async () => {
    const a = await zaloLogin("at-with-phone");
    const b = await zaloLogin("at-with-phone");
    expect(b.body.isNewUser).toBe(false);
    expect(b.body.user.id).toBe(a.body.user.id);
  });

  it("SĐT Zalo trùng user đã đăng ký bằng SĐT + OTP -> gộp vào user đó", async () => {
    await request(app).post("/api/auth/phone/otp").send({ phone: PHONE });
    const phoneUser = await request(app)
      .post("/api/auth/phone/verify")
      .send({ phone: PHONE, code: otp.lastCode(PHONE) });
    const res = await zaloLogin("at-with-phone");
    expect(res.body.isNewUser).toBe(false);
    expect(res.body.user.id).toBe(phoneUser.body.user.id);
    const me = await request(app)
      .get("/api/me")
      .set("Authorization", `Bearer ${res.body.tokens.accessToken}`);
    expect(me.body.identities.map((i: { provider: string }) => i.provider)).toEqual([
      ProviderName.ZALO,
    ]);
  });

  it("tài khoản Zalo khác cùng SĐT với user đã có Zalo -> 409 PROVIDER_ALREADY_LINKED", async () => {
    await zaloLogin("at-with-phone"); // user có Zalo z-1 + SĐT PHONE
    // Zalo id khác (Mini App khác, hoặc tài khoản Zalo khác) nhưng cùng SĐT.
    zalo.profiles.set("at-other-same-phone", {
      providerUserId: "z-3",
      emailVerified: false,
      name: "Lan 2",
      phone: PHONE,
    });
    const res = await zaloLogin("at-other-same-phone");
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe(ErrorCode.PROVIDER_ALREADY_LINKED);
  });

  it("user email liên kết Zalo -> lần sau login Zalo ra user email đó", async () => {
    const u = await registerUser(app);
    const link = await request(app)
      .post("/api/me/identities/zalo")
      .set("Authorization", u.bearer)
      .send({ accessToken: "at-no-phone" });
    expect(link.status).toBe(200);
    expect((await zaloLogin("at-no-phone")).body.user.id).toBe(u.user.id);
  });

  it("user chỉ có Zalo + SĐT từ Zalo: gỡ Zalo được (còn SĐT), gỡ tiếp SĐT thì không", async () => {
    const res = await zaloLogin("at-with-phone");
    const bearer = `Bearer ${res.body.tokens.accessToken}`;
    expect(
      (await request(app).delete("/api/me/identities/zalo").set("Authorization", bearer)).status,
    ).toBe(204);
    const last = await request(app).delete("/api/me/phone").set("Authorization", bearer);
    expect(last.body.error.code).toBe(ErrorCode.LAST_LOGIN_METHOD);
  });

  it("token Zalo sai -> 401", async () => {
    expect((await zaloLogin("rac")).status).toBe(401);
  });
});
```

</details>

[← Phase 3](03-PHONE-OTP-ZNS.md) · [README](README.md)
