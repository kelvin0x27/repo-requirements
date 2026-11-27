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

## Chuẩn bị

1. Tạo Mini App ở mini.zalo.me. Lấy **Secret key** của Mini App (Cài đặt) → `ZALO_MINI_APP_SECRET`.
   - Đây có thể là **app khác** với app gắn OA ở phase 3, nên dùng biến env riêng.
2. Muốn lấy SĐT: xin quyền **"Số điện thoại"** cho Mini App. Zalo cần duyệt quyền này.
3. Muốn lấy tên + avatar: từ zmp-sdk 2.35.0, client phải gọi `authorize({ scopes: ["scope.userInfo"] })` trước. Không có quyền này thì Graph API chỉ trả `id`.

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

**Vì sao server phải tự gọi Graph API, không nhận thẳng `{ zaloId, name, phone }` từ client?** Client có thể bị sửa: ai cũng gửi được `{ zaloId: "id của người khác" }`. Chỉ token do Zalo cấp mới chứng minh được danh tính. Server dùng token đó để **tự hỏi Zalo**.

**Thông tin API (đã đối chiếu docs.zaloplatforms.com ngày 26/11/2026):**

| | Lấy profile | Đổi phone token ra SĐT |
| --- | --- | --- |
| URL | `GET https://graph.zalo.me/v2.0/me?fields=id,name,picture` | `GET https://graph.zalo.me/v2.0/me/info` |
| Header | `access_token`, `appsecret_proof` | `access_token`, `code` (= phone token), `secret_key` (= secret của Mini App) |
| Trả về | `{ id, name, picture: { data: { url } }, error: 0 }` | `{ data: { number: "849..." }, error: 0 }` |

- `appsecret_proof` = `HMAC-SHA256(key = app secret, data = access token)` dạng hex. **Bắt buộc từ 01/01/2024.** Nó chứng minh request đến từ server đang giữ secret của app: kẻ trộm được access token cũng không gọi Graph API thay mình được.
- Lỗi được trả bằng **HTTP 200** kèm `error` khác 0.
- Tài liệu Zalo không ghi rõ dạng body khi lỗi. Code xử lý theo hướng an toàn: `error` khác 0 **hoặc** thiếu `id` / `data` đều coi là token sai.

<a id="p1-b9"></a>

## Bước 9. Đăng nhập Zalo Mini App

### 9.1. env

- `.env.example`: thêm `ZALO_MINI_APP_SECRET=` (để trống), kèm comment "Secret key của Zalo Mini App. Bỏ trống = tắt login Zalo".
- `src/config/env.ts`: thêm `ZALO_MINI_APP_SECRET` là chuỗi tuỳ chọn (giống `ZALO_APP_ID`). Không thêm điều kiện nào vào `superRefine`.

**Bỏ trống = tắt login Zalo**: `defaultProviders()` không tạo `ZaloProvider` (9.5), nên `findProvider` trả `404 UNKNOWN_PROVIDER`.

### 9.2. `identity-provider.ts`

Chỉ sửa 1 chỗ: `ExternalProfile` thêm `phone?: string` (dạng `84xxxxxxxxx`). **Chỉ điền khi provider đã xác minh SĐT.** Zalo xác minh rồi (SĐT gắn với tài khoản Zalo); Google thì không điền field này.

`ProviderName = "google" | "zalo"`, `IdentityProvider` và `findProvider` giữ nguyên từ phase 2.

### 9.3. `src/modules/auth/providers/zalo.provider.ts`: `ZaloProvider`

Dùng lại `fetchJson` (`@/lib/http`) và `normalizeVnPhone` (`@/lib/phone`) từ phase 3.

**Hằng và schema zod (cấp module):**

| Tên | Là gì |
| --- | --- |
| `GRAPH` | Gốc URL Graph API v2.0 (bảng ở mục Flow) |
| `Body` | Body client gửi: `accessToken` bắt buộc, `phoneToken` tuỳ chọn, cả hai là chuỗi không rỗng, tối đa 2048 ký tự |
| `MeResponse` | Kết quả `/me`: `id`, `name`, `picture` (ảnh nằm ở `picture.data.url`), `error`, `message` |
| `PhoneResponse` | Kết quả `/me/info`: `data` (SĐT nằm ở `data.number`), `error`, `message` |

- **Mọi field của 2 schema response đều không bắt buộc**, vì body lỗi khác hẳn body thành công. Không có `id` / `data` là chuyện kiểm tra sau, không để zod ném lỗi (zod ném lỗi trong `call` sẽ thành 503, sai nghĩa).
- `picture` và `data` cho phép cả **thiếu lẫn `null`** (zod `.nullish()`): body lỗi có thể mang `data: null`. Chỉ cho phép "thiếu" thì `null` làm parse hỏng → 503 thay vì 400.
- `number` nhận **chuỗi hoặc số**, rồi đổi sang chuỗi. Không dùng `z.coerce.string()`: nó biến giá trị thiếu thành chữ `"undefined"` và cho qua.

**Class `ZaloProvider`** implement `IdentityProvider`, `name` là `"zalo"`. Constructor nhận `config` chỉ có `appSecret` (secret của Mini App).

**`authenticate(body)`**

- **Nhận:** body thô. Parse bằng `Body`; sai dạng → `400 VALIDATION_ERROR` (error handler phase 1).
- **Trả về:** `ExternalProfile` với `provider: "zalo"`, `providerUserId` = `id` của Zalo, `emailVerified: false`, `name`, `avatarUrl` (lấy từ `picture`, có thể không có), `phone`. **Không có `email`** (Zalo không cung cấp email).
- **Lỗi:** `401 INVALID_PROVIDER_TOKEN`, `400 INVALID_PHONE_TOKEN`, `503 PROVIDER_UNAVAILABLE` (từ `call`).
- **Làm thế nào:**
  1. Gọi `call` tới `GRAPH` + `/me` với `fields=id,name,picture`, schema `MeResponse`, header `access_token` và `appsecret_proof` (= `proof(accessToken)`).
  2. `error` khác 0, **hoặc** không có `id` → `401 INVALID_PROVIDER_TOKEN`.
  3. `phone` mặc định không có. Nếu client gửi `phoneToken`:
     - gọi `call` tới `GRAPH` + `/me/info`, schema `PhoneResponse`, header `access_token`, `code` (= phone token), `secret_key` (= `appSecret`);
     - `error` khác 0, **hoặc** không có `data` → `400 INVALID_PHONE_TOKEN`;
     - `phone` = `normalizeVnPhone(data.number)`. Số nước ngoài (hàm trả `null`) thì bỏ qua SĐT nhưng **vẫn cho đăng nhập**.
  4. Trả profile.

**`proof(accessToken)`** (private): HMAC-SHA256 của access token với khoá `appSecret`, dạng hex. Đây là `appsecret_proof`.

**`call(url, schema, headers)`** (private, generic theo schema): gọi `fetchJson` với các header đó. **Mọi lỗi** (mạng, timeout, HTTP không 2xx, JSON sai schema) → `503 PROVIDER_UNAVAILABLE` (`ServiceUnavailableError`).

- **Vì sao tách 401 và 503?** 401 nghĩa là "token sai": client sẽ bắt đăng nhập lại. 503 nghĩa là "Zalo đang có vấn đề": client chỉ cần thử lại sau. Gộp làm một thì Zalo chập chờn 1 phút là người dùng bị đá ra.

### 9.4. `auth.service.ts`: `findOrCreateUser`

`loginWithProvider` không đổi (vẫn chạy `findOrCreateUser` trong `withTransaction`, dính `23505` thì chạy lại 1 lần). Tham số và kết quả `{ user, isNewUser }` của `findOrCreateUser` giữ nguyên. Thay đổi: thêm **bước gộp theo SĐT** (giữa gộp theo email và tạo mới), và lưu `phone` khi tạo user mới.

**`findOrCreateUser(p, tx)`** (private), sau phase 4 có 4 bước, mọi câu SQL chạy trên `tx`:

1. **Đã liên kết:** `identitiesRepo.touch` tìm thấy identity và `usersRepo.findById` ra user → trả user đó, `isNewUser: false`. (Giữ nguyên.)
2. **Gộp theo email đã xác minh** (Google): như phase 2. User có sẵn chưa xác minh email thì xoá mật khẩu, đánh dấu đã xác minh, thu hồi mọi phiên; rồi `attachIdentity`; đọc lại user, `isNewUser: false`. (Giữ nguyên.)
3. **Gộp theo SĐT** ← MỚI (Zalo): profile có `phone` và `usersRepo.findByPhone` ra user `byPhone` → `attachIdentity(byPhone.id, p, tx)` → trả `byPhone`, `isNewUser: false`. **Không sửa** tên / avatar của `byPhone`.
4. **Tạo mới:** `usersRepo.create` như phase 2 (email chỉ lưu khi đã xác minh, không mật khẩu, tên lấy từ profile → phần trước `@` của email → "Người dùng", avatar, cờ đã xác minh email) **cộng thêm `phone` của profile** ← MỚI; rồi `identitiesRepo.create`; `isNewUser: true`.

Cập nhật comment JSDoc của hàm thành 4 bước. `usersRepo.findByPhone` và field `phone` của `usersRepo.create` đã có từ phase 3, **không phải sửa `users.repo.ts`**.

**`attachIdentity(userId, p, tx)`** (private, đã có từ phase 2 cho bước 2; phase 4 dùng thêm cho bước 3)

- **Nhận:** id của user **có sẵn** để gộp vào, profile, `tx`.
- **Trả về:** không có gì.
- **Lỗi:** `409 PROVIDER_ALREADY_LINKED` khi user đó đã liên kết 1 tài khoản **khác** cùng provider.
- **Làm thế nào:**
  1. `identitiesRepo.listForUser(userId, tx)`.
  2. Có identity nào cùng `p.provider` → `409 PROVIDER_ALREADY_LINKED` (`ConflictError`).
  3. Không thì `identitiesRepo.create` với `userId`, provider, `providerUserId`, email của profile.
- **Vì sao phải kiểm tra trước?** Bảng identities có `UNIQUE (user_id, provider)`. Không kiểm tra thì `create` dính `23505`, `loginWithProvider` tưởng là 2 request đua nhau nên chạy lại, lần 2 vẫn dính, và lỗi bay ra thành **500**. Với Zalo chuyện này **hay xảy ra thật**: id Zalo là id theo từng Mini App (đổi Mini App là id mới), hoặc một tài khoản Zalo khác cũng mang SĐT đó. Ném lỗi trong transaction nên mọi thay đổi trước đó (kể cả bước xoá mật khẩu ở bước 2) đều bị rollback.

**Vì sao gộp theo SĐT an toàn?** `users.phone` chỉ chứa số **đã xác minh** (bằng OTP ở phase 3, hoặc do Zalo xác nhận), và `phone` trong profile cũng do Zalo xác nhận. Hai bên đều đã chứng minh sở hữu SĐT. Khác với email ở phase 2, ở đây không có trường hợp "chưa xác minh".

### 9.5. `app.ts`

`defaultProviders()` thêm 1 nhánh sau nhánh Google: có `ZALO_MINI_APP_SECRET` thì thêm một `ZaloProvider` với `appSecret` là biến đó. Phần còn lại của `app.ts` giữ nguyên từ phase 3: `AppDeps`, `defaultOtpSender`, và `createApp` (trong đó `authRouter` và `meRouter` đều nhận `rateLimitMax` = `authRateLimitMax`; `meRouter` dùng nó cho các route `/me/phone` từ phase 3).

**Không phải sửa `auth.routes.ts`, `me.routes.ts`, `me.service.ts`, `users.repo.ts`, `identities.repo.ts`, cũng không có migration mới.** `POST /social/:provider` và `POST /me/identities/:provider` đã chạy được với `zalo` nhờ `findProvider`. `DELETE /me/identities/:provider` đã có `"zalo"` trong enum `providerParam` từ phase 2. Ngoài `zalo.provider.ts` (mới), chỉ sửa: `.env.example`, `env.ts`, `identity-provider.ts`, `auth.service.ts`, `app.ts`, `tests/helpers.ts`.

**Cạm bẫy:**

- **Zalo user id là id theo từng app.** Cùng một người dùng 2 Mini App khác nhau thì có 2 id khác nhau. Đổi sang Mini App khác (hoặc chạy 2 Mini App chung 1 server) thì user không khớp với id cũ được. Bước 3 ở 9.4 chỉ nối được khi user đó **chưa có** identity `zalo` nào: đã có thì `attachIdentity` trả `409 PROVIDER_ALREADY_LINKED`. Client nên báo "SĐT này đã gắn với tài khoản Zalo khác"; gộp 2 tài khoản là tính năng chưa làm.
- Quên `appsecret_proof` → Zalo từ chối. Tính sai (dùng secret của app OA thay vì của Mini App) → cũng bị từ chối.
- Phone token sống **2 phút** và chỉ dùng được 1 lần. Client lấy token xong phải gửi ngay; gửi lại cùng token → `INVALID_PHONE_TOKEN`.
- Không có quyền `scope.userInfo` → Graph chỉ trả `id`, nên `name` trống. Code đã có tên mặc định `"Người dùng"`.
- Liên kết Zalo khi đang đăng nhập (`/me/identities/zalo`) **không** gắn SĐT từ Zalo vào tài khoản. Muốn gắn thì dùng luồng OTP của phase 3. Chỉ lúc tạo user mới thì SĐT từ Zalo mới được lưu.

**Test:**

- `tests/helpers.ts`:
  - `FakeProvider.authenticate`: lấy key từ `idToken` (Google), không có thì từ `accessToken` (Zalo). Key lạ → `401 INVALID_PROVIDER_TOKEN` như cũ.
  - `testApp()`: tạo thêm `zalo` (một `FakeProvider` tên `"zalo"`), truyền cả `google` và `zalo` vào `providers`, trả thêm `zalo`.
- `tests/zalo-provider.test.ts` (unit, không cần DB). Helper: `json` tạo `Response` 200 từ object, `provider` là `ZaloProvider` với secret thử, `headersOf` lấy header của 1 lần gọi `fetch`, `mockGraph(me, phone?)` giả `fetch`: URL có `/me/info` thì trả `phone`, còn lại trả `me`.
  - Có `id`, `name`, `picture` → profile đúng, không có `phone`. Lần gọi đầu đúng URL `/me?fields=id,name,picture`, header đúng `access_token` và `appsecret_proof` (HMAC của token với secret).
  - Có `phoneToken` → `phone` đúng; lần gọi thứ 2 gửi header `access_token`, `code`, `secret_key`.
  - Graph trả `error: -501` → 401 `INVALID_PROVIDER_TOKEN`.
  - Phone token lỗi (`error: -201`) → 400 `INVALID_PHONE_TOKEN`.
  - `fetch` reject → 503.
- `tests/zalo.test.ts`: `zalo.profiles` đăng ký sẵn `"at-with-phone"` (`z-1`, `Lan`, phone `84912345678`) và `"at-no-phone"` (`z-2`, `Minh`); helper `zaloLogin(accessToken)` gọi `POST /api/auth/social/zalo`.
  - Lần đầu có SĐT → 200, `isNewUser: true`, user `{ name: "Lan", phone, email: null }`.
  - Không chia sẻ SĐT → `phone: null`.
  - Lần sau → cùng user, `isNewUser: false`.
  - User đã đăng ký bằng SĐT + OTP, sau đó đăng nhập Zalo cùng SĐT → **cùng user**, `isNewUser: false`, `GET /api/me` có `identities` đúng `["zalo"]`.
  - User đã có Zalo (đăng nhập bằng tài khoản Zalo X, chia sẻ SĐT P), sau đó tài khoản Zalo Y khác (`z-3`) cũng chia sẻ SĐT P đăng nhập → 409 `PROVIDER_ALREADY_LINKED`.
  - User email liên kết Zalo (`POST /api/me/identities/zalo` → 200) → sau đó đăng nhập Zalo ra user email.
  - User có Zalo + SĐT: gỡ Zalo → 204; gỡ tiếp SĐT (`DELETE /api/me/phone`) → `LAST_LOGIN_METHOD`.
  - Token sai → 401.

**Thử với Zalo thật:** điền `ZALO_MINI_APP_SECRET`, chạy mini app bằng `zmp start`. Mini app phải gọi được tới server, nên server cần URL https công khai (ví dụ deploy lên VPS, hoặc dùng tunnel như `cloudflared`). Bấm đăng nhập và xem log server.

---

<a id="them-provider"></a>

# ★ CÁCH THÊM CÁCH ĐĂNG NHẬP MỚI

Ví dụ thêm **Apple**. **Không phải sửa service, route hay logic gộp tài khoản.**

**1. Thêm tên vào `ProviderName`** (`identity-provider.ts`): `"google" | "zalo" | "apple"`. Thêm `"apple"` vào enum `providerParam` ở `me.routes.ts`.

**2. Viết `src/modules/auth/providers/apple.provider.ts`:**

```ts
export class AppleProvider implements IdentityProvider {
  readonly name = "apple";
  constructor(private readonly clientId: string) {}

  async authenticate(body: unknown): Promise<ExternalProfile> {
    const { idToken } = z.object({ idToken: z.string().min(1).max(4096) }).parse(body);
    // verifyAppleIdToken: tự viết bằng thư viện jose (tải JWKS của Apple, kiểm tra aud/iss/exp).
    const payload = await verifyAppleIdToken(idToken, this.clientId); // ném lỗi -> bọc thành 401
    return {
      provider: "apple",
      providerUserId: payload.sub,
      email: payload.email?.toLowerCase(),
      emailVerified: payload.email_verified === true || payload.email_verified === "true",
      name: undefined, // Apple chỉ gửi tên ở lần đăng nhập đầu, qua client
    };
  }
}
```

**3. Thêm biến env** `APPLE_CLIENT_ID` vào `.env.example` và `src/config/env.ts` (`z.string().optional()`), giống `ZALO_MINI_APP_SECRET`. Rồi **thêm 1 nhánh vào `defaultProviders()`** ở `app.ts`:

```ts
if (env.APPLE_CLIENT_ID) list.push(new AppleProvider(env.APPLE_CLIENT_ID));
```

**4. Viết test** theo mẫu `google-provider.test.ts` (provider dùng thư viện verify) hoặc `zalo-provider.test.ts` (provider gọi HTTP, mock `fetch`): kiểm tra profile đúng và token sai ra 401. Muốn test luồng route thì thêm `new FakeProvider("apple")` vào `testApp()` trong `tests/helpers.ts`.

Checklist cho provider mới:

- [ ] `providerUserId` là id **không đổi** (`sub`), không phải email. Nếu id đổi theo app (như Zalo), user đổi app sẽ bị gộp theo email / SĐT vào tài khoản đã có identity cùng provider → `attachIdentity` trả `409 PROVIDER_ALREADY_LINKED`.
- [ ] `emailVerified` chỉ `true` khi provider **xác nhận rõ ràng**.
- [ ] `phone` chỉ điền khi provider đã xác minh SĐT.
- [ ] Token sai → `UnauthorizedError` với code `INVALID_PROVIDER_TOKEN` (401); provider không phản hồi → `ServiceUnavailableError` với code `PROVIDER_UNAVAILABLE` (503), như `call` của `ZaloProvider`.
- [ ] Kiểm tra `audience` / `client_id`: token cấp cho app khác phải bị từ chối.
- [ ] Secret để trong env, không hard-code.

---

<a id="mo-rong"></a>

# MỞ RỘNG SAU (CHƯA LÀM)

| Ý tưởng | Khi nào cần | Gợi ý |
| --- | --- | --- |
| Thu hồi access token ngay lập tức | Không chấp nhận 15 phút trễ sau khi đăng xuất / đổi mật khẩu / bị khoá | `requireAuth` kiểm tra thêm `sessions.revoked_at` (cache Redis vài giây), hoặc giảm TTL access token xuống 5 phút |
| Khoá tài khoản (ban) | Admin cần chặn user | Cột `users.disabled_at`. `startSession` và `refreshSession` từ chối user bị khoá, đồng thời thu hồi mọi phiên |
| Thêm / đổi email | User SĐT/Zalo muốn có email để đặt mật khẩu | `POST /me/email { email }` → gửi link tới email **mới** → bấm link mới ghi vào `users.email` |
| Hạn tối đa của phiên | Không muốn phiên sống mãi nhờ refresh liên tục | Thêm cột `sessions.absolute_expires_at` (ví dụ 90 ngày từ lúc đăng nhập), `rotate` không được vượt mốc này |
| Thời gian ân hạn khi refresh | Mạng chập chờn: client gửi refresh, server xoay xong nhưng client không nhận được response → bị đăng xuất | Lưu thêm `prev_token_hash` + `rotated_at`. Token cũ được dùng lại trong 10 giây thì trả lại đúng cặp token mới, không coi là dùng lại |
| Rate limit dùng chung nhiều instance | Chạy > 1 container | `rate-limit-redis` làm store cho `express-rate-limit` |
| Giới hạn đăng nhập sai theo tài khoản | Kẻ gian đổi IP liên tục để dò mật khẩu 1 tài khoản | Đếm số lần sai theo email trong Redis/DB, quá 10 lần thì khoá 15 phút |
| Hàng đợi gửi email / OTP | Cần thử lại khi SMTP/ZNS lỗi | Bảng `outbox` + worker, hoặc pg-boss / BullMQ |
| OTP dự phòng qua SMS | SĐT không có Zalo (ZNS lỗi `-118`) | Viết `SmsOtpSender implements OtpSender` (eSMS, SpeedSMS...) và `FallbackOtpSender` thử ZNS trước, lỗi `-118` thì gửi SMS |
| Xác thực 2 lớp (2FA / TOTP) | Tài khoản admin | `otplib`, cột `users.totp_secret`. Login có mật khẩu đúng thì trả `mfa_required` thay vì token |
| Passkey (WebAuthn) | Đăng nhập không cần mật khẩu trên web | `@simplewebauthn/server`, bảng `passkeys` |
| Ghi nhật ký bảo mật | Muốn tra cứu "ai đăng nhập lúc nào, từ đâu" | Bảng `auth_events` (login, đăng nhập sai, dùng lại refresh token, đổi mật khẩu...) |
| Dọn dữ liệu cũ | Bảng `sessions`, `otp_codes`, `user_tokens` phình to | Cron hằng ngày xoá dòng hết hạn hoặc đã dùng quá 30 ngày |
| Swagger / OpenAPI | Team frontend cần tài liệu API | `zod-to-openapi` sinh spec từ schema có sẵn (giống `mini-app-server`) |

---

<a id="loi-hay-gap"></a>

# LỖI HAY GẶP (PHASE 2–4)

| Triệu chứng | Nguyên nhân | Sửa |
| --- | --- | --- |
| `/social/google` luôn trả 404 `UNKNOWN_PROVIDER` | `GOOGLE_CLIENT_IDS` trống | Điền client ID, restart |
| Google luôn trả 401 | Client ID ở web khác với `GOOGLE_CLIENT_IDS` (sai `aud`), hoặc server không ra được internet để tải khoá của Google | Kiểm tra `aud` trong token (dán vào jwt.io), kiểm tra mạng |
| Nút Google lỗi `disallowed_useragent` | Chạy trong webview (Zalo Mini App) | Trong mini-app dùng Zalo hoặc SĐT |
| Không nhận được OTP (dev) | `OTP_SENDER=console`: mã chỉ nằm trong log | Tìm field `otp` trong log |
| Server không khởi động: `Production không được in OTP ra log` | `NODE_ENV=production` + `OTP_SENDER=console` | Đặt `OTP_SENDER=zns` và điền biến Zalo |
| ZNS `-124` liên tục, refresh cũng lỗi | Refresh token OA đã bị dùng (2 môi trường dùng chung, hoặc xoá DB rồi dùng lại token trong env) | Cấp quyền lại cho app, lấy refresh token mới, xoá dòng trong `zalo_oa_tokens`, đặt token mới vào env |
| ZNS `-118` | SĐT không có Zalo | Báo người dùng / dự phòng SMS |
| ZNS `-133` vào ban đêm | Zalo cấm gửi 22:00–07:00 | Kiểm tra lại với Zalo cho template OTP |
| `OTP_INVALID` dù nhập đúng mã | Mã đã bị thay bằng mã mới (bấm "gửi lại"), hoặc đã nhập sai 5 lần, hoặc quá 5 phút | Xin mã mới |
| `/social/zalo` trả 401 dù token mới lấy | Sai `ZALO_MINI_APP_SECRET` (dùng secret của app OA) → `appsecret_proof` sai | Dùng secret key của **Mini App** |
| `INVALID_PHONE_TOKEN` | Phone token quá 2 phút hoặc đã dùng | Client gọi `getPhoneNumber()` ngay trước khi gửi |
| `/social/zalo` trả 409 `PROVIDER_ALREADY_LINKED` | SĐT từ Zalo trùng user đã liên kết 1 tài khoản Zalo **khác** (đổi sang Mini App khác nên id Zalo mới, hoặc 2 tài khoản Zalo cùng SĐT) | Dùng đúng Mini App cũ; hoặc user vào tài khoản cũ, gỡ Zalo (`DELETE /api/me/identities/zalo`) rồi đăng nhập lại. Gộp 2 tài khoản là tính năng chưa làm |
| `/social/google` trả 409 `PROVIDER_ALREADY_LINKED` | Email Google trùng user đã liên kết 1 tài khoản Google **khác** | User vào tài khoản đó, gỡ Google cũ rồi đăng nhập lại |
| Cùng 1 người, 2 tài khoản | Đăng nhập Zalo **không** chia sẻ SĐT, lần khác đăng nhập SĐT + OTP | User vào tài khoản Zalo → gắn SĐT qua `/me/phone/otp`. Nếu SĐT đã thuộc tài khoản kia thì báo `PHONE_IN_USE`; gộp 2 tài khoản là tính năng chưa làm |

---

# PHẦN 2. CODE ĐÁP ÁN

Chỉ liệt kê file **mới hoặc có sửa**, nội dung là **cả file** tại cuối bước. Test được thu gọn, bấm để mở.

<a id="p2-b9"></a>

## Bước 9. Đăng nhập Zalo Mini App

Thứ tự viết: `.env.example` → `src/config/env.ts` → `src/modules/auth/providers/identity-provider.ts` → `src/modules/auth/providers/zalo.provider.ts` → `src/modules/auth/auth.service.ts` → `src/app.ts`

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
# Phase 4. Secret key của Zalo Mini App (mini.zalo.me > app > Cài đặt). Bỏ trống = tắt login Zalo.
ZALO_MINI_APP_SECRET=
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
    ZALO_MINI_APP_SECRET: z.string().optional(),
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
  phone?: string; // 84xxxxxxxxx, CHỈ điền khi provider đã xác minh SĐT (Zalo)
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

**`src/modules/auth/providers/zalo.provider.ts`**

```ts
import { createHmac } from "node:crypto";
import { z } from "zod";
import { BadRequestError, ServiceUnavailableError, UnauthorizedError } from "@/errors";
import { fetchJson } from "@/lib/http";
import { normalizeVnPhone } from "@/lib/phone";
import type { ExternalProfile, IdentityProvider } from "./identity-provider";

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
  readonly name = "zalo";

  constructor(private readonly config: { appSecret: string }) {}

  async authenticate(body: unknown): Promise<ExternalProfile> {
    const { accessToken, phoneToken } = Body.parse(body);

    const me = await this.call(
      `${GRAPH}/me?fields=id,name,picture`,
      MeResponse,
      // Bắt buộc từ 2024: chứng minh request đến từ server giữ secret của app.
      { access_token: accessToken, appsecret_proof: this.proof(accessToken) },
    );
    if ((me.error && me.error !== 0) || !me.id) {
      throw new UnauthorizedError("Invalid Zalo token", "INVALID_PROVIDER_TOKEN");
    }

    let phone: string | undefined;
    if (phoneToken) {
      const info = await this.call(`${GRAPH}/me/info`, PhoneResponse, {
        access_token: accessToken,
        code: phoneToken,
        secret_key: this.config.appSecret,
      });
      if ((info.error && info.error !== 0) || !info.data) {
        throw new BadRequestError("Invalid or expired phone token", "INVALID_PHONE_TOKEN");
      }
      // Zalo trả dạng 84xxxxxxxxx. Số nước ngoài thì bỏ qua SĐT, vẫn cho đăng nhập.
      phone = normalizeVnPhone(info.data.number) ?? undefined;
    }

    return {
      provider: "zalo",
      providerUserId: me.id, // id theo TỪNG app: cùng 1 người nhưng app khác thì id khác
      emailVerified: false, // Zalo không cung cấp email
      name: me.name,
      avatarUrl: me.picture?.data.url,
      phone,
    };
  }

  private proof(accessToken: string): string {
    return createHmac("sha256", this.config.appSecret).update(accessToken).digest("hex");
  }

  /** Lỗi mạng / Zalo sập -> 503 (khác với token sai -> 401). */
  private async call<T>(url: string, schema: z.ZodType<T>, headers: Record<string, string>) {
    try {
      return await fetchJson(url, schema, { headers });
    } catch {
      throw new ServiceUnavailableError("Zalo is not reachable", "PROVIDER_UNAVAILABLE");
    }
  }
}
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
   * 3. SĐT (đã được provider xác minh) trùng user có sẵn -> liên kết vào user đó.
   * 4. Không thì tạo user mới.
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
function defaultProviders(): IdentityProvider[] {
  const list: IdentityProvider[] = [];
  if (env.GOOGLE_CLIENT_IDS.length > 0) list.push(new GoogleProvider(env.GOOGLE_CLIENT_IDS));
  if (env.ZALO_MINI_APP_SECRET)
    list.push(new ZaloProvider({ appSecret: env.ZALO_MINI_APP_SECRET }));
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
 * Provider giả: client gửi `{ idToken: "<key>" }` (Google) hoặc `{ accessToken: "<key>" }` (Zalo), trả profile đã đăng ký sẵn cho key đó.
 * Key lạ -> 401 như token sai.
 */
export class FakeProvider implements IdentityProvider {
  readonly profiles = new Map<string, Omit<ExternalProfile, "provider">>();
  constructor(readonly name: ProviderName) {}
  async authenticate(body: unknown): Promise<ExternalProfile> {
    const b = body as { idToken?: string; accessToken?: string };
    const key = b?.idToken ?? b?.accessToken ?? "";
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
  const zalo = new FakeProvider("zalo");
  const otp = new FakeOtpSender();
  const app = createApp({ mailer, providers: [google, zalo], otpSender: otp, ...overrides });
  return { app, mailer, google, zalo, otp };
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

<details><summary><code>tests/zalo-provider.test.ts</code></summary>

```ts
import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ZaloProvider } from "@/modules/auth/providers/zalo.provider";

afterEach(() => vi.restoreAllMocks());

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const provider = new ZaloProvider({ appSecret: "mini-secret" });
const headersOf = (call: unknown[]) => (call[1] as RequestInit).headers as Record<string, string>;

function mockGraph(me: object, phone?: object) {
  return vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (url) => json(String(url).includes("/me/info") ? phone : me));
}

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
      provider: "zalo",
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
      code: "INVALID_PROVIDER_TOKEN",
    });
  });

  it("phone token hết hạn -> 400 INVALID_PHONE_TOKEN", async () => {
    mockGraph({ id: "z-1", error: 0 }, { error: -201, message: "expired" });
    await expect(
      provider.authenticate({ accessToken: "at", phoneToken: "old" }),
    ).rejects.toMatchObject({
      code: "INVALID_PHONE_TOKEN",
    });
  });

  it("Zalo không phản hồi -> 503", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    await expect(provider.authenticate({ accessToken: "at" })).rejects.toMatchObject({
      statusCode: 503,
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
    expect(me.body.identities.map((i: { provider: string }) => i.provider)).toEqual(["zalo"]);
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
    expect(res.body.error.code).toBe("PROVIDER_ALREADY_LINKED");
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
    expect(last.body.error.code).toBe("LAST_LOGIN_METHOD");
  });

  it("token Zalo sai -> 401", async () => {
    expect((await zaloLogin("rac")).status).toBe(401);
  });
});
```

</details>

[← Phase 3](03-PHONE-OTP-ZNS.md) · [README](README.md)
