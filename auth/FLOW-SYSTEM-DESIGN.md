# Auth Server — System Design Flows (Phase 1 → 4)

Sơ đồ tổng quan của hệ thống Auth. Payload, SQL, middleware chi tiết → [FLOW-DETAILED.md](FLOW-DETAILED.md).

---

## 0. Kiến trúc tổng quan

4 cách đăng nhập, cùng đi về 1 lõi:

```mermaid
flowchart LR
    P1["Email + mật khẩu"] -->|scrypt| U
    P2["Google"] -->|verify JWT Google| U
    P3["SĐT + OTP"] -->|so mã OTP| U
    P4["Zalo Mini App"] -->|Zalo Graph API| U
    U["Tìm / gộp / tạo user"] --> SS["startSession<br/>access 15p + refresh 30d"]
```

**Bảng dữ liệu:**
- `users`: 1 con người.
- `auth_identities`: tài khoản Google/Zalo gắn vào user.
- `sessions`: 1 dòng = 1 thiết bị đang đăng nhập.
- `user_tokens`: link 1 lần qua email (xác minh, đặt lại mật khẩu).
- `otp_codes`, `zalo_oa_tokens`: mã OTP (HMAC) và token OA để gửi ZNS.

---

## 1. Phase 1 — Email + Mật khẩu & Vòng đời Token

### 1.1. Đăng ký & Đăng nhập

```mermaid
flowchart LR
    subgraph Reg["POST /register"]
        R1["Băm scrypt"] --> R2["INSERT users"]
        R2 -->|trùng email| R409["409 EMAIL_TAKEN"]
        R2 --> R3["Gửi mail xác minh (nền)"]
        R3 --> R4["startSession"]
    end
    subgraph Log["POST /login"]
        L1["Tìm user theo email"] --> L2{"Mật khẩu đúng?"}
        L2 -->|sai| L401["401 INVALID_CREDENTIALS"]
        L2 -->|đúng| L3["startSession"]
    end
```

Login luôn băm mật khẩu 1 lần kể cả khi không có user, để chống dò email qua thời gian phản hồi.

### 1.2. Vòng đời token

Access token 15 phút, **không tra DB**. Hết hạn thì đổi bằng refresh token. **Refresh token cũ chết ngay sau mỗi lần đổi.**

```mermaid
flowchart TD
    A["Gọi API + access token"] --> B{"Còn hạn?"}
    B -->|có| OK["200"]
    B -->|"401 INVALID_TOKEN"| D["POST /auth/refresh"]
    D --> E{"Hash khớp?"}
    E -->|khớp| F["Cặp token mới, +30 ngày"] --> A
    E -->|"lệch, session còn sống"| H["Thu hồi session<br/>401 REFRESH_TOKEN_REUSED"]
    E -->|"hết hạn / đã logout"| J["401 INVALID_REFRESH_TOKEN"]
    H --> L["Về màn đăng nhập"]
    J --> L
```

> [!TIP]
> Client phải gom các lỗi 401 song song vào **1 lần refresh** (single-flight). Gửi 2 lần cùng 1 token → bị coi là dùng lại → bị đá ra.

### 1.3. Xác minh email & Quên mật khẩu

```mermaid
flowchart LR
    subgraph Verify["Xác minh email"]
        EV1["Mở link trong mail"] --> EV2["POST /email/verify"] --> EV3["Set email_verified_at"]
    end
    subgraph Reset["Quên mật khẩu"]
        FP1["POST /password/forgot"] --> FP2["Luôn 204<br/>có user thì gửi mail"]
        FP2 --> FP3["POST /password/reset"] --> FP4["Đổi mật khẩu<br/>đá mọi thiết bị"]
    end
```

`/password/forgot` luôn trả 204 để không lộ email có tồn tại hay không. Link reset sống 30 phút.

---

## 2. Phase 2 — Google & Luật gộp tài khoản

Client lấy `idToken` từ popup Google, server tự verify chữ ký + `aud` rồi mới tin.

```mermaid
flowchart TD
    G1["POST /social/google"] --> G2{"idToken hợp lệ?"}
    G2 -->|không| GE["401 INVALID_PROVIDER_TOKEN"]
    G2 -->|có| G3{"Đã liên kết Google?"}
    G3 -->|có| M1["Lấy user đó"]
    G3 -->|chưa| G4{"Email trùng user cũ?"}
    G4 -->|"có, đã xác minh"| M2["Gộp, giữ mật khẩu"]
    G4 -->|"có, chưa xác minh"| M3["Gộp, xoá mật khẩu<br/>đá mọi phiên cũ"]
    G4 -->|không| M4["Tạo user mới"]
    M1 & M2 & M3 & M4 --> DONE["startSession"]
```

Chỉ gộp theo email khi Google báo `email_verified = true`. Nhánh "chưa xác minh" chống chiếm nick: ai đó đăng ký trước bằng email của người khác.

**Liên kết / huỷ liên kết (`/api/me/identities/:provider`):**
- `POST`: gắn thêm Google/Zalo, nếu tài khoản đó chưa thuộc user khác.
- `DELETE`: chặn nếu đây là cách đăng nhập cuối cùng (`400 LAST_LOGIN_METHOD`).

---

## 3. Phase 3 — SĐT + OTP qua Zalo ZNS

Đăng ký và đăng nhập là **1 luồng**: OTP đúng mà SĐT chưa có tài khoản thì tự tạo user.

### 3.1. Gửi & xác minh OTP

```mermaid
flowchart TD
    subgraph Send["POST /phone/otp"]
        S1{"Khoá SĐT rồi kiểm tra spam:<br/>dưới 60s hoặc 5 lần/giờ"} -->|có| SE["429 OTP_COOLDOWN / OTP_LIMIT"]
        S1 -->|không| S2["Sinh mã 6 số, sống 5p"]
        S2 --> S3{"Gửi ZNS OK?"}
        S3 -->|lỗi| S5["Xoá mã<br/>503 OTP_SEND_FAILED"]
        S3 -->|ok| S4["200"]
    end
    subgraph Ver["POST /phone/verify"]
        V1{"Mã đúng?<br/>tối đa 5 lần thử"} -->|sai| VE["400 OTP_INVALID"]
        V1 -->|đúng| V2{"Có user SĐT này?"}
        V2 -->|có| V3["Lấy user"]
        V2 -->|chưa| V4["Tạo user mới"]
        V3 & V4 --> V5["startSession"]
    end
```

### 3.2. Giữ token Zalo OA

Refresh token của Zalo OA **chỉ dùng được 1 lần**. 2 nơi cùng refresh → token hỏng, ZNS chết.

```mermaid
flowchart LR
    A["Cần OA token"] --> B{"Còn hạn > 5p?"}
    B -->|có| C["Dùng luôn"]
    B -->|"hết / ZNS báo -124"| D["Khoá dòng trong DB"]
    D --> E{"Nơi khác vừa refresh?"}
    E -->|có| G["Dùng token mới trong DB"]
    E -->|chưa| H["Gọi Zalo đổi token<br/>lưu cả refresh mới"]
```

Trong 1 process, các lời gọi cùng lúc dùng chung 1 Promise. Giữa các instance, dùng khoá `SELECT ... FOR UPDATE`.

---

## 4. Phase 4 — Zalo Mini App

Dùng lại lõi Phase 2 & 3: thêm class `ZaloProvider`, và `findOrCreateUser` thêm bước gộp theo SĐT.

```mermaid
flowchart TD
    Z1["POST /social/zalo<br/>accessToken, phoneToken?"] --> Z2["Graph API lấy zaloId"]
    Z2 --> Z3["Có phoneToken thì đổi ra SĐT"]
    Z3 --> M1{"Đã liên kết Zalo?"}
    M1 -->|có| U1["Lấy user đó"]
    M1 -->|chưa| M2{"SĐT trùng user cũ?"}
    M2 -->|có| M3{"User đó đã có<br/>Zalo khác?"}
    M3 -->|có| E1["409 PROVIDER_ALREADY_LINKED"]
    M3 -->|chưa| U2["Gộp vào user đó"]
    M2 -->|chưa| U3["Tạo user mới"]
    U1 & U2 & U3 --> DONE["startSession"]
```

---

## 5. So sánh 4 Phase

| Phase | Endpoint | Client gửi | Server xác minh bằng | Tự gộp theo |
| --- | --- | --- | --- | --- |
| **1** | `/register`, `/login` | `email, password` | `scrypt` | Không (trùng → `409`) |
| **2** | `/social/google` | `idToken` | Chữ ký Google | Email đã xác minh |
| **3** | `/phone/otp`, `/phone/verify` | `phone` → `phone, code` | HMAC + ZNS | SĐT |
| **4** | `/social/zalo` | `accessToken, phoneToken?` | Zalo Graph API | SĐT (nếu có `phoneToken`) |
