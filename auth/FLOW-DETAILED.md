# Auth Server — Luồng chi tiết (Phase 1 → 4)

Luồng từng API: ai gọi ai, ghi gì vào DB, trả lỗi gì. Xem tổng quan ở [FLOW-SYSTEM-DESIGN.md](FLOW-SYSTEM-DESIGN.md).

**Middleware chung cho `/api/auth/*`:** `helmet` → `cors` → `express.json(10kb)` (hỏng → `400 INVALID_JSON`) → rate limit 10 req / 15 phút / IP (`429`). Riêng `refresh` và `logout` không bị rate limit.

---

## PHASE 1 — Email + Mật khẩu, Session

### 1.0. Session là gì

**1 session = 1 thiết bị đang đăng nhập = 1 dòng trong bảng `sessions`.** Cách đăng nhập nào cũng kết thúc bằng `startSession(user)`, hàm này trả về 2 token:

| | Access token | Refresh token |
| --- | --- | --- |
| Dạng | JWT `{ userId, sessionId, role }` | `"<sessionId>.<secret>"` |
| Sống | 15 phút | 30 ngày, gia hạn mỗi lần refresh |
| Dùng cho | Mọi API | Chỉ `/refresh`, `/logout` |
| Server kiểm tra | Chữ ký JWT, **không tra DB** | Tra DB, so hash |

#### a) Token nằm ở đâu

```mermaid
flowchart LR
    subgraph Client
        AT["Access token<br/>15 phút"]
        RT["Refresh token<br/>30 ngày"]
    end
    API["Các API<br/>(chỉ verify JWT)"]
    REF["/refresh, /logout"]
    ROW[("sessions<br/>1 dòng / thiết bị<br/>lưu hash của secret")]

    AT --> API
    RT --> REF --> ROW
```

#### b) Vòng đời

```mermaid
flowchart LR
    L(["Đăng nhập"]) --> A["Đang sống"]
    A -->|"refresh OK<br/>(đổi token mới)"| A
    A -->|"bị thu hồi"| R["Revoked"]
    A -->|"30 ngày không dùng"| E["Expired"]
    R --> X(["401 → đăng nhập lại"])
    E --> X
```

Session **bị thu hồi** khi:
- Người dùng logout.
- Bị đá ra từ máy khác (`DELETE /api/me/sessions`).
- Đổi mật khẩu (thu hồi mọi session trừ máy hiện tại) hoặc reset mật khẩu (thu hồi tất cả).
- Dùng lại refresh token cũ: server coi là token bị đánh cắp.

Lưu ý: thu hồi chỉ chặn được refresh. Access token đã cấp vẫn dùng được thêm **tối đa 15 phút**.

#### c) Client dùng token thế nào

```mermaid
sequenceDiagram
    participant App
    participant API
    participant Auth as /api/auth

    App->>Auth: login
    Auth-->>App: access A1 + refresh R1
    App->>API: gọi API (A1)
    API-->>App: 200
    Note over App,API: 15 phút sau
    App->>API: gọi API (A1)
    API-->>App: 401 INVALID_TOKEN
    App->>Auth: refresh (R1)
    Auth-->>App: A2 + R2 (R1 hết hiệu lực)
    App->>API: gọi lại (A2)
    API-->>App: 200
```

> [!IMPORTANT]
> Refresh token **chỉ dùng được 1 lần**. Nếu client gửi 2 request refresh song song với cùng một token, server coi request thứ hai là dùng lại token cũ, thu hồi session và người dùng bị đăng xuất. Client phải gom các lỗi 401 vào **1 lần refresh duy nhất**.

**Quản lý thiết bị:**

| API | Làm gì |
| --- | --- |
| `GET /api/me/sessions` | Liệt kê thiết bị, đánh dấu máy hiện tại |
| `DELETE /api/me/sessions/:id` | Đăng xuất 1 máy |
| `DELETE /api/me/sessions` | Đăng xuất mọi máy khác |

---

### 1.1. Đăng ký — `POST /api/auth/register`

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server
    participant DB
    participant M as Email

    C->>S: email, password, name
    alt sai format
        S-->>C: 422 VALIDATION_ERROR
    end
    S->>S: băm mật khẩu (scrypt)
    S->>DB: tạo user
    alt email đã có
        S-->>C: 409 EMAIL_TAKEN
    end
    S--)M: gửi link xác minh (chạy nền)
    S->>DB: tạo session
    S-->>C: 201 { user, tokens }
```

### 1.2. Đăng nhập — `POST /api/auth/login`

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server
    participant DB

    C->>S: email, password
    S->>DB: tìm user theo email
    S->>S: so mật khẩu (luôn băm, kể cả khi không có user)
    alt sai email hoặc mật khẩu
        S-->>C: 401 INVALID_CREDENTIALS
    end
    S->>DB: tạo session
    S-->>C: 200 { user, tokens }
```

Không có user vẫn băm một lần để thời gian phản hồi giống nhau, kẻ tấn công không dò được email nào tồn tại.

### 1.3. Refresh & Logout

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server
    participant DB

    C->>S: POST /refresh (sid.secret)
    S->>DB: đổi hash mới nếu hash cũ khớp
    alt khớp
        S-->>C: 200 cặp token mới
    else session còn sống nhưng hash lệch
        S->>DB: thu hồi session
        S-->>C: 401 REFRESH_TOKEN_REUSED
    else hết hạn / đã thu hồi
        S-->>C: 401 INVALID_REFRESH_TOKEN
    end

    C->>S: POST /logout (sid.secret)
    S->>DB: thu hồi nếu hash khớp
    S-->>C: 204 (luôn 204)
```

Việc kiểm tra và đổi hash diễn ra trong **1 câu UPDATE**, nên 2 request refresh song song không thể cùng thành công.

### 1.4. Xác minh email & Quên mật khẩu

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server
    participant DB
    participant M as Email

    Note over C,M: Xác minh email
    C->>S: POST /email/verify (token)
    S->>DB: dùng token 1 lần, đánh dấu email đã xác minh
    S-->>C: 204 hoặc 400 INVALID_TOKEN

    Note over C,M: Quên mật khẩu
    C->>S: POST /password/forgot (email)
    S--)M: gửi link reset 30 phút (nếu có user)
    S-->>C: 204 (luôn 204)

    Note over C,M: Đặt lại mật khẩu
    C->>S: POST /password/reset (token, newPassword)
    S->>DB: dùng token, đổi mật khẩu, thu hồi mọi session
    S-->>C: 204 hoặc 400 INVALID_TOKEN
```

`forgot` luôn trả 204 để không lộ email nào đã đăng ký.

---

## PHASE 2 — Google & Liên kết tài khoản

### 2.1. Đăng nhập Google — `POST /api/auth/social/google`

```mermaid
sequenceDiagram
    participant C as Client
    participant G as Google
    participant S as Server
    participant DB

    C->>G: Sign-In popup
    G-->>C: idToken
    C->>S: idToken
    S->>G: verify idToken
    alt không hợp lệ
        S-->>C: 401 INVALID_PROVIDER_TOKEN
    end
    S->>DB: tìm hoặc tạo user
    S->>DB: tạo session
    S-->>C: 200 { user, tokens, isNewUser }
```

**Tìm hoặc tạo user**, xét theo thứ tự:
1. Tài khoản Google này đã liên kết → dùng user đó.
2. Email Google (đã xác minh) trùng email một user có sẵn → gộp vào user đó. Nếu user cũ **chưa xác minh** email: xoá mật khẩu và thu hồi mọi session của user cũ, để chống chiếm tài khoản. Nếu user cũ **đã liên kết một tài khoản Google khác** → `409 PROVIDER_ALREADY_LINKED` (không gộp, mọi thay đổi bị rollback).
3. Không khớp → tạo user mới.

### 2.2. Liên kết / Huỷ liên kết — `/api/me/identities/:provider`

```mermaid
flowchart TD
    subgraph Link["POST: liên kết"]
        A1["Verify token Google/Zalo"] --> A2{"Tài khoản này<br/>thuộc ai?"}
        A2 -->|"user khác"| A3["409 IDENTITY_IN_USE"]
        A2 -->|"chính mình"| A4["200 (không đổi gì)"]
        A2 -->|"chưa ai"| A6{"Mình đã có tài khoản<br/>cùng provider khác?"}
        A6 -->|"có"| A7["409 PROVIDER_ALREADY_LINKED"]
        A6 -->|"không"| A5["Liên kết → 200"]
    end
    subgraph Unlink["DELETE: huỷ liên kết"]
        B1{"Còn cách đăng nhập khác?"}
        B1 -->|"không"| B2["400 LAST_LOGIN_METHOD"]
        B1 -->|"có"| B3["Xoá → 204"]
    end
```

---

## PHASE 3 — SĐT + OTP qua Zalo ZNS

### 3.1. Xin mã OTP — `POST /api/auth/phone/otp`

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server
    participant DB
    participant Z as Zalo ZNS

    C->>S: phone
    S->>DB: kiểm tra giới hạn gửi
    alt gửi lại dưới 60 giây
        S-->>C: 429 OTP_COOLDOWN
    else quá 5 lần / giờ
        S-->>C: 429 OTP_LIMIT
    end
    S->>DB: lưu HMAC của mã 6 số (hết hạn 5 phút)
    S->>Z: gửi mã
    alt Zalo lỗi
        S->>DB: xoá mã vừa lưu
        S-->>C: 503 OTP_SEND_FAILED
    end
    S-->>C: 200 { expiresIn: 300, resendAfter: 60 }
```

### 3.2. Lấy token OA của Zalo

```mermaid
flowchart TD
    A["Cần token OA"] --> B{"Token trong RAM<br/>còn > 5 phút?"}
    B -->|"có"| OK["Dùng luôn"]
    B -->|"không"| C["Khoá dòng token trong DB"]
    C --> D{"Máy khác vừa<br/>refresh xong?"}
    D -->|"có"| OK
    D -->|"không"| E["Gọi Zalo OAuth refresh<br/>lưu token mới vào DB"] --> OK
```

Phải khoá vì refresh token của Zalo chỉ dùng được 1 lần: nếu 2 server cùng refresh, server chậm hơn sẽ làm hỏng token. Nếu Zalo trả `-124` (token bị thu hồi), lấy token mới rồi gửi lại 1 lần.

### 3.3. Nhập OTP — `POST /api/auth/phone/verify`

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server
    participant DB

    C->>S: phone, code
    S->>DB: tăng số lần thử (tối đa 5)
    S->>S: so HMAC của mã
    alt sai / hết hạn / quá 5 lần
        S-->>C: 400 OTP_INVALID
    end
    S->>DB: đánh dấu mã đã dùng
    S->>DB: tìm user theo SĐT, chưa có thì tạo
    S->>DB: tạo session
    S-->>C: 200 { user, tokens, isNewUser }
```

**Gắn / gỡ SĐT (`/api/me/phone/*`):** dùng cùng luồng OTP với `purpose = "link"`. `POST /phone/otp` và `/phone/verify` có thêm rate limit theo IP (`429 TOO_MANY_REQUESTS`), vì 1 tài khoản có thể đổi liên tục nhiều SĐT. Lỗi có thể gặp: `400 PHONE_ALREADY_LINKED`, `409 PHONE_IN_USE`, `400 LAST_LOGIN_METHOD`.

---

## PHASE 4 — Zalo Mini App

### 4.1. Đăng nhập — `POST /api/auth/social/zalo`

```mermaid
sequenceDiagram
    participant M as Mini App
    participant S as Server
    participant Z as Zalo Graph
    participant DB

    M->>M: xin quyền, lấy accessToken (+ phoneToken)
    M->>S: accessToken, phoneToken?
    S->>Z: lấy profile
    alt token sai
        S-->>M: 401 INVALID_PROVIDER_TOKEN
    end
    opt có phoneToken
        S->>Z: lấy SĐT
    end
    S->>DB: tìm hoặc tạo user
    S->>DB: tạo session
    S-->>M: 200 { user, tokens, isNewUser }
```

**Tìm hoặc tạo user:** đã liên kết Zalo → dùng user đó. SĐT trùng một user có sẵn → gộp vào user đó (user đó đã liên kết một tài khoản Zalo khác → `409 PROVIDER_ALREADY_LINKED`). Không khớp → tạo mới. Zalo không gọi được → `503 PROVIDER_UNAVAILABLE`.

---

## Mã lỗi

Format: `{ "error": { "code", "message", "details?" } }`

| HTTP | Mã | Khi nào |
| --- | --- | --- |
| 400 | `INVALID_JSON` | Body không phải JSON |
| 400 | `INVALID_TOKEN` | Link email sai / hết hạn / đã dùng |
| 400 | `OTP_INVALID` | Mã OTP sai / hết hạn / quá 5 lần |
| 400 | `LAST_LOGIN_METHOD` | Gỡ cách đăng nhập cuối cùng |
| 400 | `PHONE_ALREADY_LINKED`, `INVALID_PHONE_TOKEN` | SĐT đã gắn / phoneToken Zalo hỏng |
| 400 | `EMAIL_ALREADY_VERIFIED`, `NO_EMAIL`, `EMAIL_REQUIRED` | Thao tác email không hợp lệ |
| 401 | `UNAUTHORIZED`, `INVALID_TOKEN` | Thiếu hoặc hết hạn access token → gọi `/refresh` |
| 401 | `INVALID_CREDENTIALS` | Sai email / mật khẩu |
| 401 | `INVALID_REFRESH_TOKEN`, `REFRESH_TOKEN_REUSED` | Refresh hỏng → đăng nhập lại |
| 401 | `INVALID_PROVIDER_TOKEN` | Token Google / Zalo sai |
| 403 | `FORBIDDEN` | Không phải admin |
| 404 | `UNKNOWN_PROVIDER` | Provider chưa cấu hình |
| 409 | `EMAIL_TAKEN`, `IDENTITY_IN_USE`, `PROVIDER_ALREADY_LINKED`, `PHONE_IN_USE` | Đã thuộc user khác |
| 422 | `VALIDATION_ERROR` | Sai schema |
| 429 | `TOO_MANY_REQUESTS`, `OTP_COOLDOWN`, `OTP_LIMIT` | Gửi quá nhiều |
| 503 | `OTP_SEND_FAILED`, `PROVIDER_UNAVAILABLE` | Zalo lỗi |
