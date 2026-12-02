# Phase 1 — Setup + Email & mật khẩu

[← README](README.md) · **Phase 1** · [Phase 2: Google →](02-GOOGLE.md)

Phase này dựng **toàn bộ phần lõi** của hệ thống auth: user, phiên đăng nhập, access token + refresh token, profile, thiết bị, email, phân quyền. Các phase sau chỉ thêm cách đăng nhập mới và dùng lại phần lõi này.

| Bước | Nội dung                                          | Hướng dẫn           | Đáp án       |
| ---- | ------------------------------------------------- | ------------------- | ------------ |
| 0    | **Setup project** (config, thư viện, DB, Mailpit) | [Phần 0](#buoc-0)   |              |
| 1    | Khung server + DB                                 | [P1](#p1-b1)        | [P2](#p2-b1) |
| 2    | Đăng ký, đăng nhập, phiên, `GET /me`              | [P1](#p1-b2)        | [P2](#p2-b2) |
| 3    | Refresh xoay vòng, logout, quản lý thiết bị       | [P1](#p1-b3)        | [P2](#p2-b3) |
| 4    | Sửa profile, đổi mật khẩu, xoá tài khoản          | [P1](#p1-b4)        | [P2](#p2-b4) |
| 5    | Xác minh email + quên mật khẩu (SMTP)             | [P1](#p1-b5)        | [P2](#p2-b5) |
| 6    | Phân quyền + rate limit                           | [P1](#p1-b6)        | [P2](#p2-b6) |
|      | Lỗi hay gặp                                       | [Xem](#loi-hay-gap) |              |

---

<a id="buoc-0"></a>

# PHẦN 0. SETUP PROJECT (làm một lần)

Cần có: Node ≥ 22, pnpm, Docker. Kiểm tra bằng `node -v`, `pnpm -v`, `docker compose version`.

### 0.1. Tạo thư mục

```bash
mkdir -p auth-server/{src,tests,migrations} && cd auth-server && git init
```

> **Không chạy `pnpm init`.** Tạo `package.json` bằng tay theo 0.2.

### 0.2. File config ở gốc project

| File                                   | Để làm gì                                                      |
| -------------------------------------- | -------------------------------------------------------------- |
| `package.json`                         | Các lệnh `dev`, `build`, `test`, `check`...                    |
| `pnpm-workspace.yaml`                  | Cho phép `esbuild` chạy script cài đặt                         |
| `tsconfig.json`, `tsconfig.build.json` | TS strict + alias `@/` → `src/`                                |
| `biome.json`                           | Format + lint                                                  |
| `vitest.config.mts`                    | Alias `@/`, env cho test, **tắt chạy song song giữa các file** |
| `docker-compose.yml`                   | Postgres cổng **5435** + **Mailpit** (hộp thư giả cho dev)     |
| `.gitignore`                           | Bỏ `node_modules`, `dist`, `.env`                              |

**`package.json`** (chưa có dependencies, 0.3 sẽ thêm)

`packageManager` ghi version pnpm của bạn (`pnpm -v`). **Phải có trước khi chạy `pnpm add`**: pnpm 12 ghi field này vào `pnpm-lock.yaml`, thêm sau thì CI báo lockfile lệch.

```json
{
  "name": "auth-server",
  "version": "0.1.0",
  "private": true,
  "type": "commonjs",
  "packageManager": "pnpm@12.16.1",
  "engines": {
    "node": ">=22"
  },
  "scripts": {
    "dev": "tsx watch --env-file-if-exists=.env src/server.ts",
    "build": "tsc -p tsconfig.build.json && tsc-alias -p tsconfig.build.json",
    "start": "node --enable-source-maps dist/server.js",
    "typecheck": "tsc --noEmit",
    "check": "biome check .",
    "check:fix": "biome check --write .",
    "test": "vitest run"
  }
}
```

**`pnpm-workspace.yaml`**

```yaml
allowBuilds:
  "@scarf/scarf": false
  esbuild: true
```

**`tsconfig.json`** (dùng cho `typecheck`, editor, test. Không xuất file)

```json
{
  "compilerOptions": {
    "target": "es2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "lib": ["es2022"],
    "types": ["node"],
    "paths": { "@/*": ["./src/*"] },
    "noEmit": true,
    "isolatedModules": true,
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "forceConsistentCasingInFileNames": true
  },
  "include": ["src", "tests", "vitest.config.mts"]
}
```

**`tsconfig.build.json`** (dùng cho `pnpm build`: chỉ build `src/` ra `dist/`, sau đó `tsc-alias` đổi `@/` thành đường dẫn tương đối)

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "noEmit": false,
    "outDir": "dist",
    "rootDir": "src",
    "sourceMap": true
  },
  "include": ["src"]
}
```

> `src/types/express.d.ts` (bước 2) nằm trong `src` nên cả 2 tsconfig đều thấy, không cần khai báo thêm.

**`biome.json`**

```json
{
  "$schema": "https://biomejs.dev/schemas/2.6.4/schema.json",
  "vcs": { "enabled": false },
  "files": { "includes": ["src/**", "tests/**", "*.json", "*.ts", "*.mts"] },
  "formatter": {
    "enabled": true,
    "indentStyle": "space",
    "indentWidth": 2,
    "lineWidth": 100
  },
  "linter": { "enabled": true, "rules": { "preset": "recommended" } },
  "javascript": {
    "formatter": { "quoteStyle": "double", "semicolons": "always" }
  },
  "assist": { "actions": { "source": { "organizeImports": "on" } } }
}
```

**`vitest.config.mts`**

```ts
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(path.dirname(fileURLToPath(import.meta.url)), "src"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Mọi file test dùng chung 1 DB và TRUNCATE trước mỗi test -> không được chạy song song.
    fileParallelism: false,
    env: {
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      DATABASE_URL: "postgres://app:app@localhost:5435/auth_test",
      JWT_SECRET: "test-secret-test-secret-test-secret-1234",
      OTP_SECRET: "test-otp-secret-test-otp-secret-1234",
      APP_URL: "http://localhost:5173",
      AUTH_RATE_LIMIT_MAX: "1000",
    },
  },
});
```

> `OTP_SECRET` (phase 3) có sẵn ở đây luôn. Từ bước 8, `env.ts` bắt buộc biến này. Khai báo trước thì sau này không phải sửa config.

**`docker-compose.yml`**

```yaml
services:
  db:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: app
      POSTGRES_PASSWORD: app
      POSTGRES_DB: auth
    ports:
      - "5435:5432" # 5432-5434 đã có project khác dùng
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U app -d auth"]
      interval: 5s
      timeout: 3s
      retries: 10

  # Hộp thư giả cho dev: mọi email gửi qua SMTP localhost:1025 hiện ở http://localhost:8025
  mailpit:
    image: axllent/mailpit:v1.27
    restart: unless-stopped
    ports:
      - "1025:1025"
      - "8025:8025"

volumes:
  pgdata:
```

**`.gitignore`**

```
node_modules
dist
.env
```

`.env.example` thay đổi theo từng bước. Bản của mỗi bước nằm ở Phần 2, bước đó.

### 0.3. Cài thư viện (đủ cho cả 4 phase)

```bash
pnpm add express@^5 helmet cors pino zod pg jsonwebtoken express-rate-limit nodemailer google-auth-library \
&& pnpm add -D typescript@^7 tsx tsc-alias vitest supertest @biomejs/biome@2.6.4 \
  @types/express @types/cors @types/node@^22 @types/supertest @types/pg @types/jsonwebtoken @types/nodemailer pino-pretty \
&& pnpm exec tsx -v && pnpm exec vitest -v && pnpm exec tsc -v
```

| Thư viện                                         | Dùng cho                         | Từ bước |
| ------------------------------------------------ | -------------------------------- | ------- |
| `express`, `helmet`, `cors`, `zod`, `pino`, `pg` | Giống guide giá vàng             | 1       |
| `jsonwebtoken`                                   | Ký / kiểm tra access token (JWT) | 2       |
| `nodemailer`                                     | Gửi email qua SMTP               | 5       |
| `express-rate-limit`                             | Giới hạn số request / IP         | 6       |
| `google-auth-library`                            | Kiểm tra ID token của Google     | 7       |

Băm mật khẩu dùng `scrypt` có sẵn trong `node:crypto`, **không cần** `bcrypt` hay `argon2`. Hai thư viện đó cần build native, dễ lỗi trên Docker Alpine.

### 0.4. Bật Postgres + Mailpit

```bash
docker compose up -d
docker compose exec db psql -U app -d auth -c "CREATE DATABASE auth_test;"
```

Mở http://localhost:8025 để xem hộp thư Mailpit (từ bước 5 mới có thư).

### 0.5. Kiểm tra setup

`pnpm check` phải in `Checked ... files`, không lỗi. `pnpm test` lúc này báo `No test files found`: vẫn đúng, vì chưa có test nào.

---

# PHẦN 1. HƯỚNG DẪN TỰ LÀM

Phần này **không có code đáp án**, chỉ mô tả. Mỗi hàm ghi **Nhận / Trả về / Lỗi / Làm thế nào**. Bí quá thì mở Phần 2 cùng bước.

<a id="p1-b1"></a>

## Bước 1. Khung server + DB

**Mục tiêu:** `GET /health` → `200 { status: "ok", uptime }`. Route không tồn tại → `404 { error: { code: "NOT_FOUND" } }`. Body JSON hỏng → `400 INVALID_JSON`. Server khởi động thì tự chạy migration.

**Cấu trúc thư mục sau bước này:**

```
auth-server/
├── .env.example, .env
├── migrations/                  (còn trống, bước 2 mới có file .sql)
├── src/
│   ├── config/
│   │   ├── env.ts               đọc + kiểm tra biến môi trường
│   │   └── logger.ts            pino logger
│   ├── db/
│   │   ├── pool.ts              kết nối Postgres + withTransaction
│   │   └── migrate.ts           chạy các file .sql trong migrations/
│   ├── middleware/
│   │   └── error-handler.ts     404 + gom mọi lỗi về 1 dạng JSON
│   ├── modules/health/
│   │   └── health.routes.ts     GET /health
│   ├── errors.ts                AppError, NotFoundError
│   ├── app.ts                   tạo Express app (chưa listen)
│   └── server.ts                điểm chạy: migrate → listen → tắt êm
└── tests/
    └── app.test.ts
```

**Luồng chạy của 1 request:**

```
request → helmet → cors → express.json ──(JSON hỏng)──────────────────────────→ errorHandler → 400 INVALID_JSON
                                │
                                └→ healthRouter ──(khớp)──→ 200 JSON
                                        └─(không khớp)→ notFoundHandler → NotFoundError → errorHandler → 404 JSON
```

**Luồng khởi động (`pnpm dev` → `src/server.ts`):** đọc env (sai thì thoát ngay) → `migrate()` → `listen(PORT)` → chờ `SIGTERM`/`SIGINT` để tắt êm.

Viết theo đúng thứ tự dưới đây: **file bị import viết trước**, nên viết tới đâu chạy `pnpm typecheck` tới đó được. Mỗi mục có link **→ Code mẫu** nhảy thẳng tới file đó ở Phần 2; bên Phần 2 có link **↑ Hướng dẫn** để quay lại.

> Nếu đã làm guide giá vàng: bước này gần như bước 1 + bước 7 bên đó. Chỉ khác `DATABASE_URL` có ngay từ đầu, logger có `redact`, app có `express.json`, error handler có nhánh `INVALID_JSON`, và `pool.ts` có thêm `Db` + `withTransaction`.

<a id="p1-b1-env-example"></a>

### 1.1. `.env.example` → copy ra `.env`

[→ Code mẫu](#p2-b1-env-example)

- **Là gì:** mẫu biến môi trường, được commit lên git. `.env` là bản thật trên máy bạn, **không commit** (đã có trong `.gitignore`).
- **Bước này cần 5 biến:**

| Biến           | Giá trị dev                              | Ý nghĩa                                                                      |
| -------------- | ---------------------------------------- | ---------------------------------------------------------------------------- |
| `NODE_ENV`     | `development`                            | Bật log có màu (`pino-pretty`)                                               |
| `PORT`         | `3000`                                   | Cổng server nghe                                                             |
| `LOG_LEVEL`    | `debug`                                  | Mức log thấp nhất được in                                                    |
| `CORS_ORIGIN`  | `*`                                      | Domain được gọi API từ trình duyệt. Nhiều domain thì cách nhau bằng dấu phẩy |
| `DATABASE_URL` | `postgres://app:app@localhost:5435/auth` | Khớp user/mật khẩu/cổng trong `docker-compose.yml` (0.2)                     |

- **Làm thế nào:** tạo `.env.example`, rồi `cp .env.example .env`.
- **Vì sao `pnpm dev` đọc được `.env`:** script `dev` có cờ `--env-file-if-exists=.env` (Node tự nạp, không cần thư viện `dotenv`). Test **không** đọc `.env`, env của test nằm trong `vitest.config.mts`.

<a id="p1-b1-env"></a>

### 1.2. `src/config/env.ts`: export `env`

[→ Code mẫu](#p2-b1-env)

- **Nhận:** `process.env` (mọi giá trị đều là chuỗi hoặc `undefined`).
- **Trả về:** object `env` đã đúng kiểu, ví dụ `{ NODE_ENV: "development", PORT: 3000, LOG_LEVEL: "debug", CORS_ORIGIN: "*", DATABASE_URL: "postgres://..." }`. `PORT` là **số**, không phải chuỗi.
- **Lỗi:** env sai hoặc thiếu (ví dụ `PORT=abc`, không có `DATABASE_URL`) → in lỗi dễ đọc rồi `process.exit(1)`.
- **Làm thế nào:**
  1. Khai báo `schema = z.object({...})`:
     - `NODE_ENV`: `z.enum(["development", "test", "production"])`, mặc định `development`.
     - `PORT`: `z.coerce.number().int().positive()` (env luôn là chuỗi, `coerce` đổi sang số), mặc định `3000`.
     - `LOG_LEVEL`: `z.enum` gồm `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`; mặc định `info`.
     - `CORS_ORIGIN`: `z.string()`, mặc định `"*"`.
     - `DATABASE_URL`: `z.string().min(1)`, **không có mặc định** (thiếu là phải báo lỗi).
  2. `const parsed = schema.safeParse(process.env)`.
  3. `!parsed.success` → `console.error("Invalid environment variables:", z.prettifyError(parsed.error))` rồi `process.exit(1)`. Dùng `console` chứ không dùng `logger`, vì logger lại cần `env`.
  4. `export const env = parsed.data`.
- **Vì sao:** config sai thì chết ngay lúc khởi động (fail fast), không đợi tới lúc có request mới lỗi. Mọi file khác import `env` là có sẵn kiểu, không ai đọc thẳng `process.env` nữa.

<a id="p1-b1-logger"></a>

### 1.3. `src/config/logger.ts`: export `logger`

[→ Code mẫu](#p2-b1-logger)

- **Nhận:** `env.LOG_LEVEL`, `env.NODE_ENV`.
- **Trả về:** 1 instance `pino` dùng chung cho cả app.
- **Làm thế nào:** `pino({ level, redact, ...transport })`:
  - `level: env.LOG_LEVEL`.
  - `redact: ["req.headers.authorization", "*.password", "*.refreshToken", "*.token", "*.code"]`: pino thay các field này bằng `[Redacted]` trước khi in.
  - Chỉ khi `NODE_ENV === "development"` mới thêm `transport: { target: "pino-pretty", options: { colorize: true } }`. Production log JSON thuần (máy đọc dễ, nhanh hơn).
- **Vì sao cần `redact`:** auth nhận mật khẩu, token, mã OTP. Lỡ `logger.info({ body })` một lần là mật khẩu nằm trong file log. `redact` chặn từ gốc.
- Test đặt `LOG_LEVEL=silent` (đã có trong `vitest.config.mts`) nên không in gì.

<a id="p1-b1-errors"></a>

### 1.4. `src/errors.ts`: `AppError`, `NotFoundError`

[→ Code mẫu](#p2-b1-errors)

**`class AppError extends Error`**

- **Nhận (constructor):** `statusCode: number`, `message: string`, `code = "APP_ERROR"`, `details?: unknown`.
- **Là gì:** lỗi "biết trước", mang sẵn HTTP status. Code nghiệp vụ chỉ cần `throw new AppError(409, "...", "EMAIL_TAKEN")`, error handler tự đọc `statusCode`, `code`, `details` để trả về.
- **Làm thế nào:**
  - Dùng parameter properties: `public readonly statusCode`, `public readonly code`, `public readonly details` ngay trong constructor.
  - Gọi `super(message)`.
  - `this.name = new.target.name` để log hiện đúng tên lớp con (`NotFoundError` chứ không phải `Error`).

**`class NotFoundError extends AppError`**

- **Nhận:** `message = "Not found"`, `code = "NOT_FOUND"`.
- **Làm thế nào:** `super(404, message, code)`.

> Bước 2 sẽ thêm các lớp lỗi khác (`UnauthorizedError`, `ConflictError`...) vào file này theo cùng kiểu.

<a id="p1-b1-error-handler"></a>

### 1.5. `src/middleware/error-handler.ts`: `notFoundHandler`, `errorHandler`

[→ Code mẫu](#p2-b1-error-handler)

**`notFoundHandler: RequestHandler`**

- Gắn **sau mọi route**. Request rơi xuống tới đây nghĩa là không route nào khớp.
- **Làm thế nào:** ``next(new NotFoundError(`Route ${req.method} ${req.path} not found`))``. Không tự trả response, để `errorHandler` lo cho đồng nhất.

**`errorHandler: ErrorRequestHandler`**

- **Nhận:** đủ **4 tham số** `(err, req, res, next)`. Express nhận ra error middleware nhờ số tham số, thiếu 1 cái là handler không bao giờ được gọi. Tham số không dùng thì đặt tên `_req`, `_next` cho Biome khỏi cảnh báo.
- **Trả về:** JSON luôn theo một dạng `{ error: { code, message, details? } }`.
- **Làm thế nào:** kiểm tra theo thứ tự, gặp loại nào thì trả rồi `return`:

| Loại lỗi             | Nhận biết                             | Status           | `code`             | `details`                                                                        |
| -------------------- | ------------------------------------- | ---------------- | ------------------ | -------------------------------------------------------------------------------- |
| Zod (body/query sai) | `err instanceof ZodError`             | 422              | `VALIDATION_ERROR` | `err.issues` đổi thành `[{ path: "email", message: "..." }]` (path nối bằng `.`) |
| Lỗi nghiệp vụ        | `err instanceof AppError`             | `err.statusCode` | `err.code`         | `err.details`                                                                    |
| Body JSON hỏng       | `err?.type === "entity.parse.failed"` | 400              | `INVALID_JSON`     | không                                                                            |
| Còn lại (bug)        | —                                     | 500              | `INTERNAL_ERROR`   | không; `logger.error({ err }, ...)` để mình xem                                  |

- **Vì sao cần nhánh `INVALID_JSON`:** `express.json()` gặp body hỏng thì ném lỗi riêng (có `type: "entity.parse.failed"`), không phải `AppError`. Thiếu nhánh này thì client gửi sai lại nhận 500, như thể server có bug.
- **Vì sao lỗi 500 không trả message gốc:** message của bug có thể lộ thông tin bên trong (đường dẫn file, câu SQL...).

<a id="p1-b1-health"></a>

### 1.6. `src/modules/health/health.routes.ts`: `healthRouter`

[→ Code mẫu](#p2-b1-health)

- **Là gì:** API kiểm tra "server còn sống không". Docker healthcheck, load balancer, uptime monitor gọi route này định kỳ.
- **Làm thế nào:** `export const healthRouter = Router()`, thêm `healthRouter.get("/health", (_req, res) => res.json({ status: "ok", uptime: process.uptime() }))`.
- `process.uptime()` là số giây process đã chạy (số thực, ví dụ `12.34`).
- Route này **không** cần đăng nhập và **không** đụng DB (DB chậm thì health vẫn trả nhanh).

<a id="p1-b1-pool"></a>

### 1.7. `src/db/pool.ts`: `pool`, `Db`, `withTransaction(fn)`

[→ Code mẫu](#p2-b1-pool)

**`pool`**

- **Là gì:** `new pg.Pool(...)`, giữ sẵn tối đa vài connection tới Postgres, ai cần thì mượn, xong trả lại. Cả app dùng chung **1** pool.
- **Làm thế nào:** truyền `connectionString: env.DATABASE_URL`, `max: 10`, `connectionTimeoutMillis: 5_000` (chờ lấy connection tối đa 5 giây), `statement_timeout: 10_000` (1 câu SQL chạy quá 10 giây thì Postgres huỷ).
- Gắn `pool.on("error", ...)` gọi `logger.error`. Không có listener này thì connection rảnh bị lỗi (ví dụ DB restart) sẽ làm **crash cả process**.

**`type Db`**

- **Là gì:** "thứ có `.query()`". Cả `pool` lẫn một client đang mở transaction đều thoả kiểu này.
- **Dùng thế nào:** mọi hàm trong repo nhận thêm tham số cuối `db: Db = pool`. Gọi bình thường thì chạy trên pool. Muốn nhiều câu chạy chung 1 transaction thì truyền client của transaction vào.
- **Làm thế nào:** `Pick<pg.Pool, "query">`.

**`withTransaction(fn)`**

- **Nhận:** hàm async `fn`, được truyền vào client đang mở transaction (`tx`, kiểu `pg.PoolClient`).
- **Trả về:** đúng giá trị `fn` trả về (generic `<T>`).
- **Lỗi:** `fn` ném lỗi thì `ROLLBACK`, rồi ném lại đúng lỗi đó.
- **Làm thế nào:**
  1. `pool.connect()` để lấy 1 client riêng. **Bắt buộc**, vì `pool.query` mỗi lần có thể chạy trên một connection khác nhau, `BEGIN` ở connection này thì `COMMIT` ở connection kia vô nghĩa.
  2. `BEGIN` → `await fn(client)` → `COMMIT`.
  3. `catch`: `ROLLBACK` rồi `throw err`.
  4. `finally`: `client.release()`. Quên release thì pool cạn connection và server treo.
- **Vì sao cần:** nhiều thao tác phải "cùng thành công hoặc cùng thất bại". Ví dụ đổi mật khẩu + đăng xuất các thiết bị khác.

<a id="p1-b1-migrate"></a>

### 1.8. `src/db/migrate.ts`: `migrate()`

[→ Code mẫu](#p2-b1-migrate)

- **Là gì:** tự viết bộ chạy migration tối giản thay vì dùng thư viện. Mỗi file `migrations/*.sql` chạy **đúng 1 lần**, theo thứ tự tên (`001_...`, `002_...`).
- **Nhận:** không. Đọc thư mục `path.resolve(process.cwd(), "migrations")`.
- **Trả về:** `Promise<void>`. Lỗi SQL thì ném ra (server không khởi động).
- **Làm thế nào:**
  1. `const client = await pool.connect()` (cần 1 connection cố định cho lock và transaction).
  2. `SELECT pg_advisory_lock(727275)`: khoá toàn DB theo 1 con số tự chọn. 2 instance khởi động cùng lúc thì instance sau đợi, không chạy trùng migration.
  3. `CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`: bảng ghi file nào đã chạy.
  4. Lấy danh sách tên đã chạy vào 1 `Set`.
  5. `readdir` thư mục, lọc `.endsWith(".sql")`, `.sort()`.
  6. Với mỗi file chưa có trong `Set`: `BEGIN` → chạy nội dung file → `INSERT INTO schema_migrations(name)` → `COMMIT`; lỗi thì `ROLLBACK` và `throw`. `logger.info({ file }, "Migration applied")`.
  7. `finally`: `pg_advisory_unlock(727275)` (bọc `.catch(() => {})`), rồi `client.release()`.
- **Bước này thư mục `migrations/` còn trống** → `migrate()` chỉ tạo bảng `schema_migrations` rồi thôi. Thư mục phải tồn tại (đã tạo ở 0.1), không thì `readdir` báo `ENOENT`.

<a id="p1-b1-app"></a>

### 1.9. `src/app.ts`: `createApp()`

[→ Code mẫu](#p2-b1-app)

- **Nhận:** chưa nhận gì (bước 2 sẽ nhận service).
- **Trả về:** Express app, **chưa listen**.
- **Làm thế nào:** `const app = express()`, rồi gắn theo đúng thứ tự (Express chạy từ trên xuống):
  1. `app.disable("x-powered-by")`: bỏ header lộ ra là Express.
  2. `app.use(helmet())`: thêm các header bảo mật mặc định.
  3. `app.use(cors({ origin }))`: `CORS_ORIGIN === "*"` thì `origin: true`, ngược lại `CORS_ORIGIN.split(",")`.
  4. `app.use(express.json({ limit: "10kb" }))`: parse body JSON. Giới hạn 10kb để chặn ai gửi body vài MB làm nghẽn server.
  5. `app.use(healthRouter)` (và các router sau này).
  6. `app.use(notFoundHandler)`.
  7. `app.use(errorHandler)`: **luôn cuối cùng**.
- **Vì sao tách khỏi `server.ts`:** test gọi `createApp()` bằng `supertest`, không cần mở cổng thật, không cần DB.

<a id="p1-b1-server"></a>

### 1.10. `src/server.ts`: điểm chạy chương trình

[→ Code mẫu](#p2-b1-server)

- Không export gì. Đây là file `pnpm dev` chạy và `pnpm start` chạy (bản build `dist/server.js`).
- **Làm thế nào:** viết `async function main()`:
  1. `await migrate()`: DB phải đúng schema trước khi nhận request.
  2. `const server = createApp().listen(env.PORT, () => logger.info(...))`.
  3. Viết `shutdown(signal)`:
     - `logger.info({ signal }, "Shutting down")`.
     - `server.close(cb)`: ngừng nhận request mới, chờ request đang chạy xong. Trong `cb`: `await pool.end()` (đóng hết connection DB) rồi `process.exit(0)`.
     - `setTimeout(() => process.exit(1), 10_000).unref()`: đóng mãi không xong thì ép thoát. `.unref()` để timer này không giữ process sống.
  4. `process.on("SIGTERM", ...)` và `process.on("SIGINT", ...)` gọi `shutdown`. `SIGINT` là khi bấm Ctrl+C, `SIGTERM` là khi Docker dừng container.
- Cuối file: `main().catch((err) => { logger.fatal({ err }, "Failed to start"); process.exit(1); })`. Ví dụ DB chưa bật → `migrate()` lỗi → log rõ ràng rồi thoát, không treo.

<a id="p1-b1-test"></a>

### 1.11. `tests/app.test.ts` + chạy thử

[→ Code mẫu](#p2-b1-test)

**Test cần viết** (dùng `supertest`: `request(createApp()).get(...)`):

| Gọi                                                                   | Mong đợi                                    |
| --------------------------------------------------------------------- | ------------------------------------------- |
| `GET /health`                                                         | `200`, `body.status === "ok"`               |
| `GET /khong-co`                                                       | `404`, `body.error.code === "NOT_FOUND"`    |
| `POST /health`, header `Content-Type: application/json`, body `{oops` | `400`, `body.error.code === "INVALID_JSON"` |

**Kiểm tra cả bước:**

```bash
pnpm typecheck && pnpm check && pnpm test   # cả 3 phải xanh, test: 3 passed
pnpm dev                                    # log: "Server listening on :3000"
curl localhost:3000/health                  # {"status":"ok","uptime":...}
docker compose exec db psql -U app -d auth -c "\dt"   # thấy bảng schema_migrations
```

Ctrl+C → log `Shutting down` rồi thoát. `pnpm dev` báo `Failed to start` kèm `ECONNREFUSED` → quên `docker compose up -d` (0.4).

<a id="p1-b2"></a>

## Bước 2. Đăng ký, đăng nhập, phiên, `GET /me`

**Mục tiêu:**

- `POST /api/auth/register { email, password, name }` → `201 { user, tokens }`.
- `POST /api/auth/login { email, password }` → `200 { user, tokens }`.
- `GET /api/me` + header `Authorization: Bearer <accessToken>` → profile.

**Luồng đăng ký / đăng nhập:**

```
register: zod parse → hash mật khẩu (scrypt) → INSERT users → startSession(user)
login:    zod parse → SELECT user theo email → verifyPassword → startSession(user)

startSession(user):
  secret = 32 byte ngẫu nhiên
  INSERT sessions (user_id, token_hash = sha256(secret), user_agent, ip, expires_at = +30 ngày)
  accessToken  = JWT { sub: userId, sid: sessionId, role }  ký HS256, sống 15 phút
  refreshToken = "<sessionId>.<secret>"
```

**Luồng `GET /api/me`:**

```
request → requireAuth: đọc "Bearer xxx" → jwt.verify → req.auth = { userId, sessionId, role }
        → meRouter → MeService.getProfile(userId) → SELECT users → toPublicUser
```

**Vì sao cần 2 loại token?**

|                 | Access token                               | Refresh token                                 |
| --------------- | ------------------------------------------ | --------------------------------------------- |
| Dạng            | JWT (có chữ ký, ai cũng đọc được nội dung) | Chuỗi ngẫu nhiên, không có ý nghĩa            |
| Sống            | 15 phút                                    | 30 ngày                                       |
| Gửi khi nào     | Mọi request                                | Chỉ khi gọi `/auth/refresh` và `/auth/logout` |
| Server kiểm tra | Chữ ký + hạn. **Không tra DB** → nhanh     | Tra DB → thu hồi được bất cứ lúc nào          |
| Bị lộ thì       | Kẻ gian dùng được tối đa 15 phút           | Bị phát hiện ở bước 3 (xoay vòng)             |

<a id="p1-b2-1"></a>

### 2.1. `.env.example` + `src/config/env.ts`

→ Code mẫu: [`.env.example`](#p2-b2-env-example) · [`env.ts`](#p2-b2-env)

Thêm 3 biến:

- `JWT_SECRET`: chuỗi **≥ 32 ký tự**, bắt buộc. Ngắn hơn thì dò được bằng brute force.
- `ACCESS_TOKEN_TTL_MINUTES`: số nguyên dương, mặc định `15`.
- `REFRESH_TOKEN_TTL_DAYS`: số nguyên dương, mặc định `30`.

Tạo secret bằng lệnh `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.

<a id="p1-b2-2"></a>

### 2.2. `src/errors.ts`

[→ Code mẫu](#p2-b2-errors)

Thêm các lớp con của `AppError`. Mỗi lớp nhận `(message, code)` có giá trị mặc định:

| Lớp                 | Status | `code` mặc định |
| ------------------- | ------ | --------------- |
| `BadRequestError`   | 400    | `BAD_REQUEST`   |
| `UnauthorizedError` | 401    | `UNAUTHORIZED`  |
| `ForbiddenError`    | 403    | `FORBIDDEN`     |
| `NotFoundError`     | 404    | `NOT_FOUND`     |
| `ConflictError`     | 409    | `CONFLICT`      |

Chỗ ném lỗi truyền `code` riêng cho từng tình huống, ví dụ email trùng thì ném `ConflictError` với code `EMAIL_TAKEN`. Client dùng `code` để `switch`, không dùng `message`.

<a id="p1-b2-3"></a>

### 2.3. `migrations/001_users_sessions.sql`

[→ Code mẫu](#p2-b2-001-users-sessions)

**Bảng `users`:**

| Cột                        | Kiểu                                                            | Ghi chú                                                             |
| -------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------- |
| `id`                       | `UUID PK DEFAULT gen_random_uuid()`                             | Dùng UUID, không dùng số tăng dần: không đoán được id của user khác |
| `email`                    | `TEXT NOT NULL UNIQUE`                                          | **Luôn lưu chữ thường** (zod transform trước khi insert)            |
| `email_verified_at`        | `TIMESTAMPTZ`                                                   | `NULL` = chưa xác minh                                              |
| `password_hash`            | `TEXT NOT NULL`                                                 | Bước 7 sẽ cho phép NULL                                             |
| `name`                     | `TEXT NOT NULL`                                                 |                                                                     |
| `avatar_url`               | `TEXT`                                                          | `NULL` = chưa có ảnh                                                |
| `role`                     | `TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin'))` |                                                                     |
| `created_at`, `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT now()`                            |                                                                     |

**Bảng `sessions`** (1 dòng = 1 thiết bị đang đăng nhập):

| Cột                                         | Ghi chú                                                    |
| ------------------------------------------- | ---------------------------------------------------------- |
| `id UUID PK`                                | Nằm ở nửa đầu refresh token                                |
| `user_id UUID FK → users ON DELETE CASCADE` | Xoá user thì xoá luôn phiên                                |
| `token_hash TEXT NOT NULL`                  | SHA-256 của nửa sau refresh token. **Không lưu token gốc** |
| `user_agent`, `ip`                          | Hiện ở màn "Thiết bị đang đăng nhập"                       |
| `created_at`, `last_used_at`                |                                                            |
| `expires_at TIMESTAMPTZ NOT NULL`           |                                                            |
| `revoked_at TIMESTAMPTZ`                    | `NULL` = còn hiệu lực                                      |

Thêm index một phần (partial index) tên `sessions_user_active` trên cột `user_id`, chỉ gồm các dòng `WHERE revoked_at IS NULL`. Lý do: các câu "liệt kê / thu hồi phiên của user" chỉ quan tâm phiên còn sống.

<a id="p1-b2-4"></a>

### 2.4. `src/lib/password.ts`: `hashPassword`, `verifyPassword`, `DUMMY_PASSWORD_HASH`

[→ Code mẫu](#p2-b2-password)

**Hằng số (không export):** `KEY_LEN` = 64 byte; `PARAMS` = tham số scrypt theo OWASP: N = 2¹⁵, r = 8, p = 1, `maxmem` 64MB (mặc định của Node chỉ 32MB, không đủ cho N = 2¹⁵).

**`derive(password, salt)`** (không export)

- **Nhận:** mật khẩu (chuỗi) và salt (`Buffer`).
- **Trả về:** Promise ra `Buffer` dài `KEY_LEN` byte.
- **Làm thế nào:** `scrypt` của `node:crypto` dùng callback, nên bọc nó trong một Promise: callback báo lỗi thì reject, có key thì resolve.

**`hashPassword(password)`**

- **Trả về:** chuỗi dạng `scrypt:<salt hex>:<hash hex>`. Ghi tên thuật toán vào đầu để sau này đổi thuật toán vẫn đọc được hash cũ.
- **Làm thế nào:**
  1. Sinh salt 16 byte ngẫu nhiên (`randomBytes`).
  2. `derive` ra key.
  3. Ghép 3 phần bằng dấu `:`, salt và key đổi sang hex.
- **Vì sao scrypt:** chậm có chủ đích (~50–100ms) và tốn RAM (~32MB), nên kẻ gian lấy được DB cũng khó dò mật khẩu. Chạy trên thread pool của libuv nên không chặn event loop.

**`verifyPassword(password, stored)`**

- **Trả về:** `boolean`.
- **Làm thế nào:**
  1. Tách `stored` theo dấu `:` thành scheme, salt hex, key hex. Scheme không phải `scrypt` hoặc thiếu phần nào → trả `false`.
  2. `derive` lại mật khẩu với salt vừa tách (đổi từ hex về `Buffer`).
  3. Trả `true` khi 2 key **cùng độ dài và** `timingSafeEqual` bằng nhau. **Không dùng `===`**.

**`DUMMY_PASSWORD_HASH`** (export): kết quả của `hashPassword` một mật khẩu giả bất kỳ. Không `await`, nên đây là một **Promise** tạo 1 lần lúc load module. Dùng ở login, xem 2.12.

<a id="p1-b2-5"></a>

### 2.5. `src/lib/crypto.ts`

[→ Code mẫu](#p2-b2-crypto)

| Hàm                       | Trả về                              | Làm thế nào                                                                   |
| ------------------------- | ----------------------------------- | ----------------------------------------------------------------------------- |
| `randomToken(bytes = 32)` | Chuỗi 43 ký tự, dùng được trong URL | `randomBytes` rồi mã hoá `base64url`                                          |
| `sha256(value)`           | Hex 64 ký tự                        | `createHash` với thuật toán SHA-256, xuất hex                                 |
| `safeEqual(a, b)`         | `boolean`                           | Đổi 2 chuỗi sang `Buffer`, khác độ dài thì `false`, còn lại `timingSafeEqual` |

**Vì sao token chỉ cần SHA-256 mà mật khẩu phải dùng scrypt?** Token là 32 byte ngẫu nhiên (2²⁵⁶ khả năng), không ai dò nổi. Mật khẩu do người đặt nên dễ đoán, phải băm chậm.

<a id="p1-b2-6"></a>

### 2.6. `src/modules/users/users.repo.ts`

[→ Code mẫu](#p2-b2-users-repo)

**`type Role = "user" | "admin"`** (export, file khác import từ đây).

**`UserRow`**: interface khớp từng cột của bảng `users` (tên snake_case), `role: Role`.

**`toPublicUser(u)`**

- **Nhận:** `UserRow`.
- **Trả về:** object tên camelCase gồm `id`, `email`, `emailVerified` (`true` khi `email_verified_at` khác `null`), `name`, `avatarUrl`, `role`, `createdAt`.
- **Không bao giờ** trả `password_hash`. Mọi chỗ trả user cho client đều phải đi qua hàm này.

**`PublicUser`** (type): suy ra từ kiểu trả về của `toPublicUser` (`ReturnType`), khỏi khai báo 2 lần.

**`usersRepo`**: object chứa các hàm, mỗi hàm nhận tham số cuối `db` (kiểu `Db`, mặc định `pool`):

| Hàm                                     | Làm gì                                                            |
| --------------------------------------- | ----------------------------------------------------------------- |
| `findById(id)`                          | Tìm theo khoá chính, trả `UserRow` hoặc `undefined`               |
| `findByEmail(email)`                    | Tìm theo email (đã là chữ thường), trả `UserRow` hoặc `undefined` |
| `create({ email, passwordHash, name })` | `INSERT` rồi `RETURNING *`, trả dòng vừa tạo                      |

<a id="p1-b2-7"></a>

### 2.7. `src/modules/auth/tokens.ts`

[→ Code mẫu](#p2-b2-tokens)

**`AccessClaims`** = `{ userId, sessionId, role: Role }`. **`Tokens`** = `{ accessToken, refreshToken, expiresIn }`. `expiresIn` tính bằng giây, để client biết khi nào cần refresh.

**`accessTtlSeconds()`**: số phút `ACCESS_TOKEN_TTL_MINUTES` đổi ra giây. Dùng chung cho hạn của JWT và `expiresIn` của `Tokens`.

**`signAccessToken(claims)`**

- **Nhận:** `AccessClaims`. **Trả về:** chuỗi JWT.
- **Làm thế nào:** `jwt.sign` với payload chỉ gồm `sid` (= `sessionId`) và `role`; `userId` đặt vào claim chuẩn `sub` (option `subject`); ký bằng `JWT_SECRET`, `algorithm: "HS256"`, hết hạn sau `accessTtlSeconds()`.
- **Chỉ nhét vào JWT những gì cần.** Nội dung JWT ai cũng đọc được (chỉ là base64). Không bao giờ để email, SĐT hay thông tin nhạy cảm trong đó.

**`verifyAccessToken(token)`**

- **Trả về:** `AccessClaims` hoặc `null`. Không ném lỗi.
- **Làm thế nào:**
  1. Trong `try`: `jwt.verify` với `JWT_SECRET` và `algorithms: ["HS256"]`.
  2. Payload là chuỗi, thiếu `sub`, `sid` không phải chuỗi, hoặc `role` không phải `user`/`admin` → `null`.
  3. Hợp lệ → trả `AccessClaims` (`userId` lấy từ `sub`, `sessionId` từ `sid`, `role`).
  4. `catch` (sai chữ ký, hết hạn, chuỗi rác) → `null`.
- **Bắt buộc ghi `algorithms: ["HS256"]`.** Thiếu dòng này thì kẻ gian gửi token có header `"alg": "none"` (không có chữ ký) và có thể được chấp nhận.

**Refresh token**:

| Hàm                                     | Làm gì                                                                                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `newRefreshSecret()`                    | `randomToken(32)`                                                                                                                                |
| `formatRefreshToken(sessionId, secret)` | Nối 2 phần bằng dấu chấm: `<sessionId>.<secret>`                                                                                                 |
| `parseRefreshToken(token)`              | Tách theo dấu chấm. Trả `{ sessionId, secret }`, hoặc `null` khi thiếu phần nào, có **nhiều hơn 2** phần, hoặc `sessionId` không khớp regex UUID |

**Vì sao gắn `sessionId` vào token?** Để tra DB bằng khoá chính (`WHERE id = ...`), rồi mới so hash. Nếu chỉ có secret thì phải `WHERE token_hash = ...`, và không biết token thuộc phiên nào khi phát hiện dùng lại (bước 3).

<a id="p1-b2-8"></a>

### 2.8. `src/modules/auth/sessions.repo.ts`

[→ Code mẫu](#p2-b2-sessions-repo)

- **`SessionRow`**: interface khớp từng cột của bảng `sessions`.
- **`sessionsRepo`**: bước này chỉ cần **`create({ userId, tokenHash, userAgent?, ip?, ttlDays }, db = pool)`** → `SessionRow`. `INSERT` rồi `RETURNING *`; `userAgent`/`ip` không có thì lưu `NULL`. `expires_at` tính ngay trong SQL bằng `now() + make_interval(days => ...)`: dùng giờ của DB, không dùng giờ của server Node.

<a id="p1-b2-9"></a>

### 2.9. `src/modules/auth/session.service.ts`: `ClientInfo`, `startSession(user, client, db?)`

[→ Code mẫu](#p2-b2-session-service)

**`ClientInfo`** (interface, export): `userAgent` và `ip`, đều không bắt buộc. Thông tin thiết bị lấy từ request, hiện trong danh sách thiết bị.

**`startSession(user, client, db = pool)`**

- **Nhận:** `user` (chỉ cần `id` và `role` của `UserRow`), `client: ClientInfo`, `db` (mặc định `pool`, truyền client transaction nếu cần tạo phiên chung transaction với việc khác).
- **Trả về:** `Tokens`.
- **Làm thế nào:**
  1. Sinh `secret` bằng `newRefreshSecret()`.
  2. `sessionsRepo.create` với `tokenHash` = `sha256(secret)`, `userAgent` cắt tối đa 255 ký tự, `ip`, `ttlDays` = `REFRESH_TOKEN_TTL_DAYS`, truyền `db` xuống.
  3. `accessToken` = `signAccessToken` với `userId`, `sessionId` = id phiên vừa tạo, `role` của user.
  4. `refreshToken` = `formatRefreshToken(id phiên, secret)`; `expiresIn` = `accessTtlSeconds()`.

<a id="p1-b2-10"></a>

### 2.10. `src/types/express.d.ts` + `src/middleware/auth.ts`

→ Code mẫu: [`express.d.ts`](#p2-b2-express-d) · [`auth.ts`](#p2-b2-auth)

**`express.d.ts`**: mở rộng kiểu `Request` của Express (trong `declare global`, namespace `Express`) thêm field không bắt buộc `auth` kiểu `AccessClaims`.

**`requireAuth`** (middleware)

- **Lỗi:** thiếu header → `401 UNAUTHORIZED`; token sai/hết hạn → `401 INVALID_TOKEN`. Lỗi đi qua `next(err)`.
- **Làm thế nào:**
  1. Đọc header `authorization`. Không bắt đầu bằng `Bearer ` → `UnauthorizedError` (code mặc định).
  2. Cắt phần token, gọi `verifyAccessToken`. Trả `null` → `UnauthorizedError` code `INVALID_TOKEN`.
  3. Hợp lệ → gán claims vào `req.auth` rồi `next()`.
- **Code `INVALID_TOKEN` rất quan trọng với client.** Gặp code này thì client gọi `/auth/refresh`, không đá người dùng ra màn đăng nhập.

**`currentAuth(req)`**: trả `req.auth`. Không có thì ném `UnauthorizedError`. Dùng trong handler cho khỏi phải viết `req.auth!`.

**`clientInfo(req)`**: trả `ClientInfo` gồm header `user-agent` và `req.ip`.

<a id="p1-b2-11"></a>

### 2.11. `src/modules/auth/auth.schema.ts`

[→ Code mẫu](#p2-b2-auth-schema)

- `email` (const, không export): email hợp lệ, tối đa 254 ký tự, **transform sang chữ thường**. Nhờ đó `An@Example.com` và `an@example.com` là cùng một tài khoản.
- `passwordSchema` (export, bước 4 dùng lại): chuỗi **8–128 ký tự**. Có giới hạn trên vì scrypt băm chuỗi 1MB cũng tốn CPU.
- `registerSchema`: `email`, `password` (= `passwordSchema`), `name` (trim, 1–100 ký tự).
- `loginSchema`: `email`, `password` chỉ cần 1–128 ký tự. Login **không** kiểm tra độ dài tối thiểu 8: quy tắc mật khẩu có thể đổi, user cũ vẫn phải đăng nhập được.
- Export type `RegisterInput`, `LoginInput` (suy ra bằng `z.infer`).

<a id="p1-b2-12"></a>

### 2.12. `src/modules/auth/auth.service.ts`: `class AuthService`

[→ Code mẫu](#p2-b2-auth-service)

**Hằng số:** `PG_UNIQUE_VIOLATION` = mã lỗi `23505` của Postgres (vi phạm `UNIQUE`).

**`register(input, client)`**

- **Nhận:** `RegisterInput`, `ClientInfo`.
- **Trả về:** `{ user, tokens }` (`user` là `PublicUser`).
- **Lỗi:** email đã có → `409 EMAIL_TAKEN`.
- **Làm thế nào:**
  1. `hashPassword` mật khẩu (đặt **ngoài** `try`).
  2. Trong `try`: `usersRepo.create`, rồi trả `user` qua `toPublicUser` và `tokens` từ `startSession(user, client)`.
  3. `catch`: lỗi có `code` bằng `PG_UNIQUE_VIOLATION` → ném `ConflictError` code `EMAIL_TAKEN`. Lỗi khác ném lại nguyên vẹn.
- **Vì sao không SELECT trước để kiểm tra email?** Hai request đăng ký cùng email chạy song song thì cả 2 đều SELECT thấy "chưa có", rồi cả 2 INSERT. Để ràng buộc `UNIQUE` của DB quyết định là an toàn duy nhất.

**`login(input, client)`**

- **Nhận:** `LoginInput`, `ClientInfo`.
- **Trả về:** `{ user, tokens }`, giống `register`.
- **Lỗi:** sai email **hoặc** sai mật khẩu → **cùng một lỗi** `401 INVALID_CREDENTIALS`.
- **Làm thế nào:**
  1. `usersRepo.findByEmail`.
  2. `verifyPassword` với `password_hash` của user; **không có user thì dùng `await DUMMY_PASSWORD_HASH`**. Tức là **luôn băm 1 lần**, kể cả khi không có user.
  3. Không có user hoặc sai mật khẩu → ném `UnauthorizedError` code `INVALID_CREDENTIALS`.
  4. Trả `{ user, tokens }` như `register` (gọi `startSession`).
- **Vì sao phải băm cả khi không có user?** Nếu email không tồn tại mà trả lời ngay (1ms), còn email có thật mất 80ms để băm, kẻ gian đo thời gian là biết email nào đã đăng ký (_timing attack_).

<a id="p1-b2-13"></a>

### 2.13. `src/modules/auth/auth.routes.ts`: `authRouter(service)`

[→ Code mẫu](#p2-b2-auth-routes)

Là hàm nhận `service` và trả về `Router` (không phải biến `Router` dùng chung): test tạo service giả được, và mỗi app có router riêng.

| Route            | Handler                                                                               |
| ---------------- | ------------------------------------------------------------------------------------- |
| `POST /register` | Parse body bằng `registerSchema` → `service.register` (kèm `clientInfo(req)`) → `201` |
| `POST /login`    | Parse bằng `loginSchema` → `service.login` (kèm `clientInfo(req)`) → `200`            |

<a id="p1-b2-14"></a>

### 2.14. `src/modules/me/me.service.ts` + `me.routes.ts`

→ Code mẫu: [`me.service.ts`](#p2-b2-me-service) · [`me.routes.ts`](#p2-b2-me-routes)

- **`class MeService`**, **`getProfile(userId)`**: `usersRepo.findById`. Không thấy → `404 USER_NOT_FOUND` (token còn hạn nhưng user đã bị xoá). Có thì trả qua `toPublicUser`. Bước 4 sẽ tách đoạn "tìm user, không thấy thì 404" ra hàm private `getUser` để dùng lại.
- **`meRouter(service)`**: gắn `requireAuth` cho cả router ngay đầu hàm, nên mọi route `/me` đều cần đăng nhập. `GET /` → `getProfile` với `userId` lấy từ `currentAuth(req)`.

<a id="p1-b2-15"></a>

### 2.15. `src/app.ts`

[→ Code mẫu](#p2-b2-app)

Mount `authRouter(new AuthService())` ở `/api/auth` và `meRouter(new MeService())` ở `/api/me`, sau `healthRouter` và trước `notFoundHandler`.

**Cạm bẫy:**

- Quên `toLowerCase` email → cùng một người tạo được 2 tài khoản.
- Trả `user` lấy thẳng từ DB → lộ `password_hash`. Luôn dùng `toPublicUser`.
- Báo lỗi khác nhau cho "email không tồn tại" và "sai mật khẩu" → kẻ gian dò được danh sách email.
- `jwt.verify` không ghi `algorithms` → bị tấn công bằng `alg: none`.
- Log `req.body` của route login → mật khẩu nằm trong log. Đã có `redact` ở logger, nhưng tốt nhất là đừng log body.

<a id="p1-b2-test"></a>

**Test (`tests/helpers.ts` + `tests/auth.test.ts`):**

→ Code mẫu: [`tests/helpers.ts`](#p2-b2-test-helpers) · [`tests/auth.test.ts`](#p2-b2-test-auth)

- `helpers.ts`:
  - `resetDb()`: `TRUNCATE users CASCADE`.
  - `registerUser(app, overrides)`: đăng ký 1 user với email tự tăng (`user1@example.com`...). Trả `{ email, password, user, tokens, bearer }`.
- Mỗi file test:
  - `beforeAll(migrate)`, `beforeEach(resetDb)`, `afterAll(pool.end)`.
- Các ca cần test:
  - register → 201, có token, **không có `password_hash`**; refresh token khớp regex `uuid.43 ký tự`; `expiresIn = 900`.
  - DB lưu `password_hash` bắt đầu bằng `scrypt:`.
  - Email trùng (khác hoa thường) → 409 `EMAIL_TAKEN`.
  - Mật khẩu 3 ký tự → 422, `details[0].path = "password"`.
  - Login đúng → 200; sau register + login thì có **2** dòng `sessions`.
  - Sai mật khẩu và email không tồn tại → **body giống hệt nhau**.
  - `GET /me` có token → 200; không token → 401.
  - Token ký bằng secret khác / đã hết hạn / `alg: none` / chuỗi rác → 401 `INVALID_TOKEN`.
  - Xoá user rồi gọi `/me` → 404.

<a id="p1-b3"></a>

## Bước 3. Refresh xoay vòng, logout, quản lý thiết bị

**Mục tiêu:**

- `POST /api/auth/refresh { refreshToken }` → `{ tokens }` mới. Token cũ chết ngay.
- Token cũ bị dùng lại → `401 REFRESH_TOKEN_REUSED` và **cả phiên bị thu hồi**.
- `POST /api/auth/logout { refreshToken }` → `204`.
- `GET /api/me/sessions`, `DELETE /api/me/sessions/:id`, `DELETE /api/me/sessions` (đăng xuất thiết bị khác).

**Refresh xoay vòng (rotation) là gì?**

```
Đăng nhập:  phiên S, hash = h(A)          client giữ "S.A"
Refresh 1:  gửi "S.A"  → khớp h(A) → đổi hash = h(B), trả "S.B"
Refresh 2:  gửi "S.B"  → khớp h(B) → đổi hash = h(C), trả "S.C"

Kẻ gian trộm được "S.B" và dùng SAU khi chủ đã refresh 2:
            gửi "S.B"  → hash hiện tại là h(C), KHÔNG khớp
            → phiên S còn sống mà token sai = token cũ bị dùng lại
            → THU HỒI phiên S. Cả kẻ gian lẫn chủ đều bị đăng xuất, chủ đăng nhập lại.
```

Ngược lại, kẻ gian refresh trước: chủ dùng "S.B" bị lệch hash, cũng thu hồi. Dù ai đi trước thì token bị lộ cũng chỉ sống tới lần refresh kế tiếp của người còn lại.

**Luồng `refreshSession(token, client)`:**

```
parse "S.secret" ── sai dạng ──→ 401 INVALID_REFRESH_TOKEN
      │
      ▼
UPDATE sessions SET token_hash = h(mới), last_used_at, expires_at = now()+30d
 WHERE id = S AND token_hash = h(secret) AND chưa thu hồi AND chưa hết hạn
 RETURNING ..., role của user
      │
      ├─ có dòng → ký access token mới (role MỚI NHẤT từ DB) → trả "S.mới"
      └─ không có dòng → SELECT phiên S
             ├─ phiên còn sống → token cũ bị dùng lại → revoke(S) → 401 REFRESH_TOKEN_REUSED
             └─ không có / đã thu hồi / hết hạn → 401 INVALID_REFRESH_TOKEN
```

<a id="p1-b3-1"></a>

### 3.1. `src/modules/auth/sessions.repo.ts`: thêm hàm

[→ Code mẫu](#p2-b3-sessions-repo)

Các hàm mới chạy thẳng trên `pool`, chỉ `revokeAllForUser` nhận thêm `db` (bước 4 gọi nó trong transaction).

| Hàm                                              | Trả về                                                 | Làm gì                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------ | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `findById(id)`                                   | `SessionRow` hoặc `undefined`                          | Tìm phiên theo khoá chính                                                                                                                                                                                                                                                                                                  |
| `rotate({ id, oldHash, newHash, ip?, ttlDays })` | `SessionRow` **kèm `role` của user**, hoặc `undefined` | 1 câu `UPDATE sessions ... FROM users` (join để lấy role). Điều kiện: đúng `id`, **`token_hash` = `oldHash`**, chưa thu hồi, chưa hết hạn. Đặt `token_hash` = `newHash`, `last_used_at` = bây giờ, `ip` mới (không có thì giữ ip cũ, dùng `COALESCE`), `expires_at` = bây giờ + `ttlDays`. `RETURNING` dòng phiên + `role` |
| `revoke(id, userId?)`                            | `boolean`: `true` khi đúng 1 dòng bị sửa               | Đặt `revoked_at` = bây giờ cho phiên `id` còn sống. Có `userId` thì thêm điều kiện phiên phải thuộc user đó (để user chỉ thu hồi được phiên của mình)                                                                                                                                                                      |
| `revokeAllForUser(userId, exceptId?, db = pool)` | Số phiên bị thu hồi (`rowCount`, null thì 0)           | Thu hồi mọi phiên còn sống của user, **trừ** `exceptId` nếu có (thiết bị đang dùng)                                                                                                                                                                                                                                        |
| `listActive(userId)`                             | `SessionRow[]`                                         | Phiên chưa thu hồi, chưa hết hạn, mới dùng gần nhất lên đầu (`last_used_at` giảm dần)                                                                                                                                                                                                                                      |

Mẹo cho tham số không bắt buộc: truyền `null` khi không có, và viết điều kiện dạng `($2::uuid IS NULL OR user_id = $2)`. Phải ép kiểu `::uuid` vì Postgres không đoán được kiểu của `NULL`.

**`rotate` phải là 1 câu `UPDATE ... WHERE token_hash = cũ`** (compare-and-swap). Nếu viết thành `SELECT` rồi mới `UPDATE`, 2 request cùng token chạy song song sẽ cùng SELECT thấy khớp, và cùng nhận token mới.

`expires_at` được dời thêm 30 ngày mỗi lần refresh (_sliding expiration_): người dùng thường xuyên thì không bao giờ bị đăng xuất, còn 30 ngày không mở app thì phải đăng nhập lại.

<a id="p1-b3-2"></a>

### 3.2. `src/modules/auth/session.service.ts`: thêm `refreshSession`, `endSession`

[→ Code mẫu](#p2-b3-session-service)

**`invalidRefresh`** (hàm const ở cấp module, không export): mỗi lần gọi tạo một `UnauthorizedError` code `INVALID_REFRESH_TOKEN`. Dùng ở 2 chỗ trong `refreshSession`.

**`refreshSession(refreshToken, client)`**

- **Nhận:** chuỗi refresh token, `ClientInfo`.
- **Trả về:** `Tokens` mới.
- **Lỗi:** sai dạng / không có phiên / phiên đã thu hồi / hết hạn → `401 INVALID_REFRESH_TOKEN`; token cũ bị dùng lại → `401 REFRESH_TOKEN_REUSED`.
- **Làm thế nào:**
  1. `parseRefreshToken(refreshToken)` → `{ sessionId, secret }`. Ra `null` → ném `invalidRefresh()`. Các bước sau dùng lại `sessionId` và `secret` này.
  2. Sinh secret mới bằng `newRefreshSecret()`.
  3. `sessionsRepo.rotate` với `id` = `sessionId` trong token, `oldHash` = `sha256` của secret cũ, `newHash` = `sha256` của secret mới, `ip` của client, `ttlDays` = `REFRESH_TOKEN_TTL_DAYS`.
  4. `rotate` trả `undefined` thì phân biệt 2 trường hợp:
     - `sessionsRepo.findById(sessionId)` lấy phiên, với `sessionId` là phần trước dấu chấm của refresh token (đã tách ở bước 1). Phiên **còn sống** (có, chưa thu hồi, `expires_at` còn ở tương lai) → đây là token cũ bị dùng lại: `sessionsRepo.revoke(sessionId)` (không truyền `userId`), `logger.warn` kèm `sessionId` + `userId` (lấy từ `user_id` của phiên vừa tìm được), rồi ném `UnauthorizedError` code `REFRESH_TOKEN_REUSED`.
     - Còn lại → ném `invalidRefresh()`.
  5. Thành công → trả `Tokens`: `accessToken` ký bằng `user_id`, `id` phiên và **`role` mà `rotate` vừa trả về** (role mới nhất trong DB); `refreshToken` = `formatRefreshToken(id phiên, secret mới)`; `expiresIn` = `accessTtlSeconds()`.

**`endSession(refreshToken)`**

- **Trả về:** `void`. **Không bao giờ ném lỗi**: đăng xuất bằng token rác vẫn coi là thành công (idempotent).
- **Làm thế nào:**
  1. `parseRefreshToken`. Ra `null` → `return` luôn.
  2. `sessionsRepo.findById(sessionId)`, với `sessionId` lấy từ kết quả `parseRefreshToken` ở bước 1.
  3. Chỉ khi có phiên **và** `token_hash` của nó bằng `sha256` của secret trong token thì mới `sessionsRepo.revoke`. Phải khớp hash, vì biết mỗi `sessionId` (ví dụ do lộ qua log) thì không được phép đăng xuất người khác.

<a id="p1-b3-3"></a>

### 3.3. `auth.schema.ts` + `auth.routes.ts`

→ Code mẫu: [`auth.schema.ts`](#p2-b3-auth-schema) · [`auth.routes.ts`](#p2-b3-auth-routes)

**`auth.schema.ts`**: thêm và export `refreshSchema` = `z.object({ refreshToken })`, trong đó `refreshToken` là chuỗi 1–200 ký tự.

**`auth.routes.ts`**: trong `authRouter`, thêm 2 route dưới đây. Cả 2 gọi thẳng 2 hàm `refreshSession` và `endSession` viết ở [mục 3.2](#p1-b3-2), import từ `./session.service` (`import { endSession, refreshSession } from "./session.service"`), **không** gọi qua `service` (`AuthService`) như `/register`, `/login`. Nhớ import thêm `refreshSchema` từ `./auth.schema`.

| Route                | Các bước trong handler                                                                                                                                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /refresh`      | 1. `refreshSchema.parse(req.body)` lấy ra `refreshToken`. 2. Gọi `await refreshSession(refreshToken, clientInfo(req))`, nhận về `Tokens`. 3. Trả `200` với body `{ tokens }` (`res.json({ tokens })`).                       |
| `POST /logout`       | 1. `refreshSchema.parse(req.body)` lấy ra `refreshToken`. 2. Gọi `await endSession(refreshToken)`. 3. Trả `204` không có body (`res.status(204).end()`).                                                                     |

- `/logout` **không gắn middleware `requireAuth`** (không cần access token), vì lúc người dùng bấm đăng xuất thì access token có thể đã hết hạn. Chỉ cần refresh token trong body.
- Body sai dạng (thiếu `refreshToken`, quá 200 ký tự...) → `refreshSchema.parse` ném lỗi Zod → error handler trả `422`, giống `/register`, `/login`.

<a id="p1-b3-4"></a>

### 3.4. `me.service.ts` + `me.routes.ts`: quản lý thiết bị

→ Code mẫu: [`me.service.ts`](#p2-b3-me-service) · [`me.routes.ts`](#p2-b3-me-routes)

#### `src/modules/me/me.service.ts`: thêm 3 hàm vào `class MeService`

Import thêm `sessionsRepo` từ `@/modules/auth/sessions.repo`.

**`listSessions(userId, currentSessionId)`**: danh sách thiết bị đang đăng nhập.

- **Nhận:** `userId` của người đang gọi API, `currentSessionId` là id phiên của thiết bị đang gọi API (lấy từ access token).
- **Trả về:** mảng object, mỗi phần tử ứng với 1 phiên còn sống: `{ id, userAgent, ip, createdAt, lastUsedAt, current }`.
- **Làm thế nào:**
  1. `sessionsRepo.listActive(userId)`.
  2. `map` từng dòng sang camelCase: `id` ← `id`, `userAgent` ← `user_agent`, `ip` ← `ip`, `createdAt` ← `created_at`, `lastUsedAt` ← `last_used_at`.
  3. Thêm `current` = `s.id === currentSessionId`.
- **Không** trả `token_hash`, `user_id`, `expires_at`, `revoked_at` ra ngoài.

**`revokeSession(userId, sessionId)`**: đăng xuất 1 thiết bị cụ thể.

- **Nhận:** `userId` của người đang gọi API, `sessionId` là **id phiên muốn thu hồi, lấy từ URL `:id`** (không phải phiên trong access token).
- **Lỗi:** không có phiên đó / phiên đã thu hồi / phiên thuộc user khác → `404 SESSION_NOT_FOUND`.
- **Làm thế nào:**
  1. `sessionsRepo.revoke(sessionId, userId)`. **Bắt buộc truyền `userId`** để user A không thu hồi được phiên của user B.
  2. Trả `false` → ném `new NotFoundError("Session not found", "SESSION_NOT_FOUND")`.

**`revokeOtherSessions(userId, currentSessionId)`**: đăng xuất mọi thiết bị khác, giữ lại thiết bị đang dùng.

- **Nhận:** `userId`, `currentSessionId` (từ access token).
- **Trả về:** `{ revoked: <số phiên bị thu hồi> }`.
- **Làm thế nào:** `sessionsRepo.revokeAllForUser(userId, currentSessionId)`.

#### `src/modules/me/me.routes.ts`: thêm 3 route

- Khai báo ở đầu file (ngoài hàm `meRouter`): `const idParam = z.object({ id: z.uuid() })`. Import `z` từ `zod`.
- `currentAuth(req)` trả `{ userId, sessionId }`, với `sessionId` là phiên của thiết bị đang gọi API.

| Route                  | Các bước trong handler                                                                                                                                                                       | Trả về                                    |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `GET /sessions`        | 1. Lấy `{ userId, sessionId }` từ `currentAuth(req)`. 2. Gọi `service.listSessions(userId, sessionId)`.                                                                                      | `200 { items: <kết quả listSessions> }`   |
| `DELETE /sessions/:id` | 1. Lấy `userId` từ `currentAuth(req)`. 2. Lấy `id` bằng `idParam.parse(req.params).id`. 3. Gọi `service.revokeSession(userId, id)`.                                                           | `204` không body (`res.status(204).end()`) |
| `DELETE /sessions`     | 1. Lấy `{ userId, sessionId }` từ `currentAuth(req)`. 2. Gọi `service.revokeOtherSessions(userId, sessionId)`.                                                                               | `200 { revoked: <số phiên> }`             |

- **Phải parse `:id` bằng `idParam`.** Không parse thì chuỗi rác đi thẳng vào SQL, Postgres báo lỗi kiểu `uuid` → `500`.

**Phía client, phải làm đúng (không làm thì người dùng bị đăng xuất vô cớ):**

- **Chỉ 1 request refresh chạy tại một thời điểm.** App bắn 5 API cùng lúc, cả 5 nhận 401 và cùng gọi refresh với **cùng 1 token**. Request thứ 2 trở đi bị coi là dùng lại token, phiên bị thu hồi. Client phải dùng chung 1 Promise refresh (_single-flight_), giống kỹ thuật ở bước 5 của guide giá vàng.
- Refresh xong phải **lưu refresh token mới ngay**, trước khi làm việc khác.

**Cạm bẫy:**

- `SELECT` rồi `UPDATE` thay vì 1 câu `UPDATE ... WHERE token_hash` → race condition (xem 3.1).
- Ký access token mới bằng `role` cũ trong access token cũ → admin bị hạ quyền vẫn giữ quyền mãi. Luôn lấy `role` từ DB lúc refresh (`rotate` trả kèm `u.role`).
- `DELETE /sessions/:id` không lọc `user_id` → user A đăng xuất được thiết bị của user B.

<a id="p1-b3-test"></a>

**Test (`tests/sessions.test.ts`):**

→ Code mẫu: [`tests/sessions.test.ts`](#p2-b3-test-sessions)

- refresh → 200, token mới khác token cũ, **cùng `sessionId`**, access token mới gọi `/me` được.
- Dùng lại token cũ → 401 `REFRESH_TOKEN_REUSED`; sau đó token mới cũng 401.
- 2 refresh cùng lúc bằng 1 token (`Promise.all`) → status là `[200, 401]`.
- Phiên hết hạn (sửa `expires_at` trong DB) → 401 `INVALID_REFRESH_TOKEN`.
- Token rác (`abc`, `not-a-uuid.x`, UUID toàn số 0) → 401.
- Đổi `role` trong DB rồi refresh → payload JWT mới có `role` mới.
- logout → 204, refresh token chết; logout bằng token rác → vẫn 204.
- Liệt kê phiên: 2 phiên, đúng 1 phiên `current`, `userAgent` đúng.
- Thu hồi 1 thiết bị → refresh token của thiết bị đó chết, thiết bị này vẫn sống.
- Thu hồi phiên của user khác → 404, phiên kia vẫn sống.
- `DELETE /sessions` → `{ revoked: 1 }`, thiết bị hiện tại vẫn refresh được.

<a id="p1-b4"></a>

## Bước 4. Sửa profile, đổi mật khẩu, xoá tài khoản

**Mục tiêu:** `PATCH /api/me`, `PUT /api/me/password`, `DELETE /api/me`.

<a id="p1-b4-1"></a>

### 4.1. `users.repo.ts`: thêm hàm

[→ Code mẫu](#p2-b4-users-repo)

| Hàm                                           | Trả về                                                                    | Ghi chú                                                                                                                                                                                                                                                     |
| --------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `updateProfile(id, input)`                    | `UserRow` sau khi sửa (`RETURNING *`), hoặc `undefined` nếu không có user | `input` gồm `name` và `avatarUrl`, đều không bắt buộc; **`avatarUrl` phải nhận cả `null`** (khớp `.nullable()` ở schema 4.2, khai báo thiếu `null` thì TS báo lỗi khi service truyền input vào). Chỉ sửa field **được gửi**, xem bên dưới. Chạy trên `pool` |
| `updatePassword(id, passwordHash, db = pool)` | `void`                                                                    | Nhận `db` vì được gọi trong transaction                                                                                                                                                                                                                     |
| `delete(id)`                                  | `void`                                                                    | Xoá dòng user. Bảng `sessions` tự xoá theo nhờ `ON DELETE CASCADE`                                                                                                                                                                                          |

Cả `updateProfile` lẫn `updatePassword` đều cập nhật `updated_at` = bây giờ.

**Chỉ sửa field được gửi trong `updateProfile`:**

- `name`: không gửi thì truyền `null`, SQL dùng `COALESCE($2, name)` để giữ tên cũ.
- `avatarUrl` khó hơn, vì phải phân biệt "không gửi" (giữ nguyên) với "gửi `null`" (xoá ảnh). `COALESCE` không phân biệt được 2 trường hợp này. Cách làm: truyền thêm 1 tham số boolean "có gửi `avatarUrl` không" (khác `undefined`), rồi `CASE WHEN $3::boolean THEN $4 ELSE avatar_url END`.

<a id="p1-b4-2"></a>

### 4.2. `src/modules/me/me.schema.ts`

[→ Code mẫu](#p2-b4-me-schema)

- `updateProfileSchema`:
  - `name`: không bắt buộc, trim, 1–100 ký tự.
  - `avatarUrl`: không bắt buộc, được phép `null` (= xoá ảnh), URL tối đa 500 ký tự, **chỉ nhận http(s)** (`z.url` với `protocol: /^https?$/`). Để chặn `javascript:alert(1)`: web render `<img src>` hay `<a href>` từ chuỗi đó sẽ bị XSS.
  - `.refine`: phải có ít nhất 1 trong 2 field (khác `undefined`).
- `changePasswordSchema`: `currentPassword` 1–128 ký tự, `newPassword` = `passwordSchema` (import từ `auth.schema.ts`). Thêm `.refine` bắt mật khẩu mới khác mật khẩu hiện tại, lỗi gắn vào `path` `newPassword`.
- `deleteAccountSchema`: `password` 1–128 ký tự.
- Export type `UpdateProfileInput`, `ChangePasswordInput`, `DeleteAccountInput`.

<a id="p1-b4-3"></a>

### 4.3. `me.service.ts`

[→ Code mẫu](#p2-b4-me-service)

**`private getUser(userId)`** (mới, tách từ `getProfile` của bước 2)

- **Trả về:** `UserRow` (dòng đầy đủ, **có** `password_hash`, chỉ dùng nội bộ service).
- **Lỗi:** không thấy → `404 USER_NOT_FOUND` (token còn hạn nhưng user đã bị xoá).
- **Làm thế nào:** `usersRepo.findById`; không có thì ném `NotFoundError` code `USER_NOT_FOUND`.
- **Vì sao tách:** `getProfile`, `changePassword`, `deleteAccount` đều cần "lấy user, không có thì 404". Viết 1 lần.

**`getProfile(userId)`**: sửa lại thành gọi `this.getUser` rồi trả qua `toPublicUser`.

**`updateProfile(userId, input)`**

- **Nhận:** `userId`, `UpdateProfileInput`. **Trả về:** profile mới (`toPublicUser`).
- **Lỗi:** user không tồn tại → `404 USER_NOT_FOUND`.
- **Làm thế nào:** gọi thẳng `usersRepo.updateProfile`, **không** qua `getUser`. Câu `UPDATE ... RETURNING *` vừa sửa vừa trả về dòng mới. Nếu nó trả `undefined` (token còn hạn nhưng user đã bị xoá) thì ném 404. Có dòng thì trả qua `toPublicUser`.
- **Vì sao không `findById` rồi mới update:** tốn thêm 1 query, mà giữa 2 query user vẫn có thể bị xoá. Kiểm tra kết quả của `RETURNING` vừa gọn hơn vừa đúng hơn.

**`changePassword(userId, currentSessionId, input)`**

- **Nhận:** `userId`, `sessionId` của thiết bị đang gọi, `ChangePasswordInput`. **Trả về:** không có gì.
- **Lỗi:** không có user → `404 USER_NOT_FOUND`; sai mật khẩu hiện tại → `401 WRONG_PASSWORD`.
- **Làm thế nào:**
  1. `this.getUser`.
  2. `verifyPassword` mật khẩu hiện tại với `password_hash`. Sai → ném `UnauthorizedError` code `WRONG_PASSWORD`.
  3. `hashPassword` mật khẩu mới **trước** khi mở transaction, vì scrypt mất ~80ms, không nên giữ transaction lâu như vậy.
  4. `withTransaction`, trong đó (cùng `tx`): `usersRepo.updatePassword`, rồi `sessionsRepo.revokeAllForUser` **trừ `currentSessionId`**.
- **Vì sao đăng xuất thiết bị khác:** người ta đổi mật khẩu thường vì nghi bị lộ. Kẻ gian đang đăng nhập ở máy khác phải bị đá ra. Thiết bị hiện tại thì giữ lại, kẻo người dùng vừa đổi xong đã bị bắt đăng nhập lại.

**`deleteAccount(userId, input)`**

- **Nhận:** `userId`, `DeleteAccountInput`. **Lỗi:** `404 USER_NOT_FOUND`; sai mật khẩu → `401 WRONG_PASSWORD`.
- **Làm thế nào:** `this.getUser` → `verifyPassword` sai thì ném `UnauthorizedError` code `WRONG_PASSWORD` → đúng thì `usersRepo.delete`.
- **Vì sao bắt nhập lại mật khẩu:** ai cầm được access token (máy quên khoá chẳng hạn) cũng không được phép xoá tài khoản.

`listSessions`, `revokeSession`, `revokeOtherSessions` của bước 3 giữ nguyên.

<a id="p1-b4-4"></a>

### 4.4. `me.routes.ts`

[→ Code mẫu](#p2-b4-me-routes)

| Route           | Handler                                                                              | Trả về      |
| --------------- | ------------------------------------------------------------------------------------ | ----------- |
| `PATCH /`       | Parse bằng `updateProfileSchema` → `service.updateProfile`                           | Profile mới |
| `PUT /password` | Parse bằng `changePasswordSchema` → `service.changePassword` (truyền cả `sessionId`) | `204`       |
| `DELETE /`      | Parse bằng `deleteAccountSchema` → `service.deleteAccount`                           | `204`       |

`userId`, `sessionId` lấy từ `currentAuth(req)`.

**Cạm bẫy:**

- `UPDATE users SET name = $2, avatar_url = $3` → gửi mỗi `name` thì avatar bị xoá thành NULL.
- Đổi mật khẩu mà không thu hồi phiên khác → kẻ gian vẫn ở lại trong tài khoản tới 30 ngày.

<a id="p1-b4-test"></a>

**Test (`tests/profile.test.ts`):**

→ Code mẫu: [`tests/profile.test.ts`](#p2-b4-test-profile)

- Sửa tên + avatar.
- Chỉ gửi avatar thì tên giữ nguyên; `avatarUrl: null` thì avatar bị xoá.
- Body `{}` → 422; avatar `javascript:...` → 422.
- Đổi mật khẩu:
  - mật khẩu cũ không đăng nhập được, mật khẩu mới đăng nhập được;
  - refresh token của thiết bị khác chết, của thiết bị này vẫn sống.
- Sai mật khẩu hiện tại → 401 `WRONG_PASSWORD`; mật khẩu mới trùng cũ → 422.
- Xoá tài khoản đúng mật khẩu → đếm `users` = 0, `sessions` = 0. Sai mật khẩu → 401, `/me` vẫn 200.

<a id="p1-b5"></a>

## Bước 5. Xác minh email + quên mật khẩu (SMTP)

**Mục tiêu:**

- Đăng ký xong, server gửi email chứa link `<APP_URL>/verify-email?token=...`. Web/mini-app mở link, lấy `token` trên URL rồi `POST /api/auth/email/verify { token }` → `emailVerified: true`.
- `POST /api/auth/email/resend` (cần đăng nhập) để gửi lại.
- `POST /api/auth/password/forgot { email }` → **luôn `204`** → email chứa link `<APP_URL>/reset-password?token=...`.
- `POST /api/auth/password/reset { token, newPassword }` → `204`.

**Luồng quên mật khẩu:**

```
forgot(email) → có user? ── không ──→ 204 (không gửi gì, không cho biết)
                    │ có
                    ▼
       token = randomToken()
       transaction: huỷ mọi token reset cũ + INSERT user_tokens(hash(token), hết hạn 30 phút)
       gửi mail CHẠY NỀN (không await) → 204

reset(token, newPassword) → transaction:
       UPDATE user_tokens SET used_at = now() WHERE hash = h(token) AND chưa dùng AND chưa hết hạn RETURNING user_id
       ├─ không có → 400 INVALID_TOKEN (rollback)
       └─ có → đổi mật khẩu + đánh dấu email đã xác minh + THU HỒI MỌI PHIÊN
```

<a id="p1-b5-1"></a>

### 5.1. env

→ Code mẫu: [`.env.example`](#p2-b5-env-example) · [`env.ts`](#p2-b5-env)

| Biến                     | Mặc định                       | Ghi chú                                                          |
| ------------------------ | ------------------------------ | ---------------------------------------------------------------- |
| `APP_URL`                | (bắt buộc)                     | `z.url()`. Link trong email trỏ về đây                           |
| `SMTP_HOST`              | `localhost`                    | Dev là Mailpit                                                   |
| `SMTP_PORT`              | `1025`                         | Prod thường là `587` (STARTTLS) hoặc `465` (SSL)                 |
| `SMTP_SECURE`            | `false`                        | `true` khi dùng cổng 465                                         |
| `SMTP_USER`, `SMTP_PASS` | trống                          | Trống thì không gửi thông tin đăng nhập SMTP (Mailpit không cần) |
| `MAIL_FROM`              | `Aihay <no-reply@aihay.local>` |                                                                  |

**Cạm bẫy với env dạng boolean:** `z.coerce.boolean()` biến chuỗi `"false"` thành `true`, vì chuỗi khác rỗng nào cũng là truthy. Khai báo helper `bool` đầu `env.ts`: chỉ nhận đúng `"true"`/`"false"` (`z.enum`) rồi transform thành boolean. `SMTP_SECURE` dùng `bool`, mặc định `false`. `SMTP_USER`, `SMTP_PASS` là chuỗi không bắt buộc.

<a id="p1-b5-errors"></a>

`errors.ts`: thêm `TooManyRequestsError` (429, code mặc định `TOO_MANY_REQUESTS`). [→ Code mẫu](#p2-b5-errors)

<a id="p1-b5-2"></a>

### 5.2. `migrations/002_user_tokens.sql`

[→ Code mẫu](#p2-b5-002-user-tokens)

Bảng `user_tokens` chứa token 1 lần dùng gửi qua email:

| Cột                                                  | Ghi chú                                               |
| ---------------------------------------------------- | ----------------------------------------------------- |
| `id BIGSERIAL PK`                                    |                                                       |
| `user_id UUID NOT NULL FK → users ON DELETE CASCADE` |                                                       |
| `purpose TEXT NOT NULL`                              | `CHECK` chỉ nhận `verify_email` hoặc `reset_password` |
| `token_hash TEXT NOT NULL UNIQUE`                    | Chỉ lưu SHA-256, không lưu token gốc                  |
| `expires_at TIMESTAMPTZ NOT NULL`                    |                                                       |
| `used_at TIMESTAMPTZ`                                | `NULL` = chưa dùng                                    |
| `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`      | Dùng cho cooldown gửi lại                             |

Thêm index `user_tokens_user` trên `(user_id, purpose)`.

<a id="p1-b5-3"></a>

### 5.3. `src/lib/mailer.ts`

[→ Code mẫu](#p2-b5-mailer)

- **`MailMessage`** (interface): `to`, `subject`, `text`, `html` (không bắt buộc).
- **`Mailer`** (interface): một method `send(msg)` trả Promise rỗng. Service chỉ biết interface này, giống cách `PriceService` chỉ biết `PriceSource`.
- **`class SmtpMailer implements Mailer`**:
  - Field private `transport`, tạo bằng `nodemailer.createTransport` từ `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`; chỉ gửi `auth` (user/pass) khi có `SMTP_USER`; `connectionTimeout` 10 giây. Hàm này **chưa mở kết nối**, lần `send` đầu tiên mới kết nối.
  - `send(msg)`: `sendMail` với `from` = `MAIL_FROM` cộng các field của `msg`.

<a id="p1-b5-4"></a>

### 5.4. `src/modules/auth/emails.ts`

[→ Code mẫu](#p2-b5-emails)

- `link(path, token)` (const, không export): ghép `APP_URL` + `path` + `?token=<token>`.
- `verifyEmailMessage(to, name, token)`: link `/verify-email`, subject "Xác minh email của bạn", ghi hết hạn sau 24 giờ.
- `resetPasswordMessage(to, name, token)`: link `/reset-password`, subject "Đặt lại mật khẩu", ghi hết hạn sau 30 phút.

Cả hai trả `MailMessage` dạng `text` (không có `html`). Nội dung email cần ghi:

- Link.
- Thời hạn của link.
- "Nếu bạn không yêu cầu thì bỏ qua email này".

<a id="p1-b5-5"></a>

### 5.5. `src/modules/auth/user-tokens.repo.ts`

[→ Code mẫu](#p2-b5-user-tokens-repo)

**`TokenPurpose`** (type, export): `verify_email` hoặc `reset_password`. Object **`userTokensRepo`**:

| Hàm                                                             | Trả về                      | Ghi chú                                                                                                                                                                                                         |
| --------------------------------------------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create({ userId, purpose, tokenHash, ttlMinutes }, db = pool)` | `void`                      | `INSERT`, `expires_at` = bây giờ + `ttlMinutes` phút (`make_interval(mins => ...)`)                                                                                                                             |
| `consume(tokenHash, purpose, db = pool)`                        | `user_id`, hoặc `undefined` | **1 câu `UPDATE`** đặt `used_at` = bây giờ, điều kiện: đúng hash, đúng `purpose`, `used_at IS NULL`, chưa hết hạn; `RETURNING user_id`. 2 request dùng cùng link cùng lúc thì chỉ 1 request nhận được `user_id` |
| `invalidateAll(userId, purpose, db = pool)`                     | `void`                      | Đặt `used_at` = bây giờ cho mọi token chưa dùng của user với `purpose` đó. Gửi link mới thì link cũ chết                                                                                                        |
| `lastCreatedAt(userId, purpose)`                                | `Date`, hoặc `undefined`    | `created_at` của token mới nhất (sắp giảm dần, lấy 1). Để chặn bấm "gửi lại" liên tục. Chạy trên `pool`                                                                                                         |

<a id="p1-b5-users-repo"></a>

`users.repo.ts` thêm **`markEmailVerified(id, db = pool)`** → `void`: đặt `email_verified_at` = bây giờ **chỉ khi đang `NULL`** (dùng `COALESCE`, đã xác minh thì giữ thời điểm cũ), cập nhật `updated_at`. Gọi nhiều lần cũng không sao. [→ Code mẫu](#p2-b5-users-repo)

<a id="p1-b5-6"></a>

### 5.6. `auth.schema.ts`

[→ Code mẫu](#p2-b5-auth-schema)

- `oneTimeToken` (const, không export): chuỗi 1–200 ký tự.
- `verifyEmailSchema`: `token` (= `oneTimeToken`).
- `forgotPasswordSchema`: `email` (dùng lại const `email` ở 2.11, nên cũng tự chuyển chữ thường).
- `resetPasswordSchema`: `token` (= `oneTimeToken`), `newPassword` (= `passwordSchema`).
- Export thêm type `ResetPasswordInput`.

<a id="p1-b5-7"></a>

### 5.7. `auth.service.ts`

[→ Code mẫu](#p2-b5-auth-service)

**Hằng số** (thêm cạnh `PG_UNIQUE_VIOLATION`): `VERIFY_TTL_MINUTES` = 24 giờ tính bằng phút, `RESET_TTL_MINUTES` = 30, `RESEND_COOLDOWN_MS` = 60 giây.

**`AuthDeps`** (interface, export): chỉ có `mailer: Mailer`. `AuthService` giờ có constructor nhận `deps: AuthDeps` (lưu thành field private readonly).

**`register(input, client)`** (sửa)

- Nhận, trả về, lỗi như bước 2 (`409 EMAIL_TAKEN`).
- **Thay đổi:** khai báo biến `user` (kiểu `UserRow`) trước `try`; `try` giờ **chỉ bọc** `usersRepo.create` (bắt `PG_UNIQUE_VIOLATION` như cũ). Sau `try`: `await this.sendVerification(user)`, rồi mới trả `{ user, tokens }` với `startSession` như cũ.
- **Vì sao thu hẹp `try`:** `catch` chỉ nên xử lý lỗi của câu `INSERT`. Các bước sau (tạo token, tạo phiên) không liên quan tới email trùng.

**`login`**: giữ nguyên.

**`verifyEmail(token)`**

- **Trả về:** không có gì. **Lỗi:** link sai / đã dùng / hết hạn → `400 INVALID_TOKEN`.
- **Làm thế nào:** `userTokensRepo.consume` với `sha256(token)` và purpose `verify_email`. Không ra `userId` → ném `BadRequestError` code `INVALID_TOKEN`. Có thì `usersRepo.markEmailVerified`.

**`resendVerification(userId)`**

- **Lỗi:** không có user → `401 UNAUTHORIZED`; đã xác minh → `400 EMAIL_ALREADY_VERIFIED`; gửi lại quá nhanh → `429 TOO_MANY_REQUESTS`.
- **Làm thế nào:**
  1. `usersRepo.findById`. Không có → `UnauthorizedError` (code mặc định).
  2. `email_verified_at` đã có giá trị → `BadRequestError` code `EMAIL_ALREADY_VERIFIED`.
  3. `userTokensRepo.lastCreatedAt` (purpose `verify_email`). Có và cách hiện tại chưa tới `RESEND_COOLDOWN_MS` → `TooManyRequestsError` (code mặc định).
  4. `this.sendVerification(user)`.

**`sendVerification(user)`** (private)

- **Làm thế nào:**
  1. Sinh `token` bằng `randomToken()`.
  2. `withTransaction`: `userTokensRepo.invalidateAll` (purpose `verify_email`, link cũ hết hiệu lực) rồi `userTokensRepo.create` với `tokenHash` = `sha256(token)`, `ttlMinutes` = `VERIFY_TTL_MINUTES`. Cả 2 dùng `tx`.
  3. **Sau** transaction: `this.sendInBackground` với thư `verifyEmailMessage(email, name, token)`.

**`forgotPassword(email)`**

- **Lỗi:** không bao giờ. **Trả về:** không có gì.
- **Làm thế nào:** `usersRepo.findByEmail`; không có → `return` luôn (không gửi gì). Có thì làm giống `sendVerification` nhưng purpose `reset_password`, `ttlMinutes` = `RESET_TTL_MINUTES`, thư `resetPasswordMessage`.

**`resetPassword(input)`**

- **Nhận:** `ResetPasswordInput`. **Lỗi:** link sai / đã dùng / hết hạn → `400 INVALID_TOKEN`.
- **Làm thế nào:**
  1. `hashPassword` mật khẩu mới **trước**, ngoài transaction.
  2. `withTransaction`, mọi câu dùng `tx`:
     - `userTokensRepo.consume` với `sha256(token)`, purpose `reset_password`. Không ra `userId` → ném `BadRequestError` code `INVALID_TOKEN` (transaction rollback).
     - `usersRepo.updatePassword`.
     - `usersRepo.markEmailVerified`.
     - `sessionsRepo.revokeAllForUser` **không truyền `exceptId`**: thu hồi **mọi** phiên.

**`sendInBackground(msg)`** (private)

- **Nhận:** `MailMessage`. **Trả về:** không có gì, **không await**.
- **Làm thế nào:** gọi `this.deps.mailer.send(msg)` và gắn `.catch` ghi `logger.error` kèm `err` và `to`. Không `.catch` thì lỗi SMTP thành unhandled rejection và có thể làm sập process.

**Vì sao gửi mail chạy nền (không await)?**

1. SMTP chậm (2–5 giây) hoặc sập thì API vẫn trả lời ngay.
2. `forgot-password` trả lời nhanh như nhau dù email có tồn tại hay không. Nếu await thì email có thật chậm hơn vài giây, và kẻ gian đo được.

Đổi lại, nếu gửi lỗi thì người dùng không biết, chỉ có log. Muốn chắc chắn gửi được (có thử lại) thì xem "Mở rộng sau" ở [file 04](04-ZALO-MINI-APP.md#mo-rong).

**Vì sao `resetPassword` đánh dấu email đã xác minh?** Mở được link trong hộp thư nghĩa là người đó sở hữu email.

<a id="p1-b5-8"></a>

### 5.8. `auth.routes.ts` + `app.ts`

→ Code mẫu: [`auth.routes.ts`](#p2-b5-auth-routes) · [`app.ts`](#p2-b5-app)

**Routes** (đều trả `204`):

| Route                   | Handler                                                             | Cần đăng nhập                                        |
| ----------------------- | ------------------------------------------------------------------- | ---------------------------------------------------- |
| `POST /email/verify`    | Parse bằng `verifyEmailSchema` → `service.verifyEmail(token)`       |                                                      |
| `POST /email/resend`    | `service.resendVerification` với `userId` từ `currentAuth(req)`     | ✓ (`requireAuth` gắn riêng route này, trước handler) |
| `POST /password/forgot` | Parse bằng `forgotPasswordSchema` → `service.forgotPassword(email)` |                                                      |
| `POST /password/reset`  | Parse bằng `resetPasswordSchema` → `service.resetPassword`          |                                                      |

**`app.ts`:**

- **`AppDeps`** (interface, export): những thứ gọi ra bên ngoài, giờ chỉ có `mailer`.
- `createApp` nhận `overrides` (một phần của `AppDeps`, mặc định rỗng). Dựng `deps`: `mailer` lấy từ `overrides`, không có thì `new SmtpMailer()`. Rồi `new AuthService(deps)`. Test truyền `FakeMailer`.

**Vì sao link email dẫn về web rồi web mới POST, không phải `GET /api/auth/email/verify?token=`?** Gmail, Outlook và các phần mềm diệt virus **tự mở mọi link trong email** để quét. Nếu link là GET đổi trạng thái thì token bị dùng mất trước khi người dùng kịp bấm.

**Cạm bẫy:**

- Lưu token gốc trong DB → lộ DB là reset được mật khẩu của mọi người. Chỉ lưu `sha256`.
- `forgot-password` trả 404 khi email không tồn tại → kẻ gian dò được email nào có tài khoản.
- Reset mật khẩu mà không thu hồi phiên → kẻ gian đã vào được tài khoản vẫn ở lại.
- Không huỷ link cũ khi gửi link mới → mọi link từng gửi đều còn dùng được tới khi hết hạn.

<a id="p1-b5-test"></a>

**Test:**

→ Code mẫu: [`tests/helpers.ts`](#p2-b5-test-helpers) · [`tests/email.test.ts`](#p2-b5-test-email)

- `tests/helpers.ts`:
  - `class FakeMailer implements Mailer` lưu thư vào mảng `sent`. Method `lastToken(to)` lấy token từ link trong thư gần nhất gửi tới `to` (regex `token=([\w-]+)`), không có thì ném lỗi.
  - `testApp()` tạo `FakeMailer`, trả `{ app, mailer }` với `app` tạo bằng `createApp` có truyền `mailer` đó. (Bước 6 mới thêm tham số `overrides`.)
  - Các file test cũ đổi `createApp()` thành `testApp()`.
- `tests/email.test.ts`:
  - Đăng ký → thư chứa `http://localhost:5173/verify-email?token=` → verify 204 → `/me` có `emailVerified: true`.
  - Token dùng lần 2 → 400 `INVALID_TOKEN`.
  - DB lưu hash 64 ký tự hex, khác token gốc.
  - Token hết hạn → 400.
  - Gửi lại:
    - lùi `created_at` 2 phút → resend 204 → resend ngay lần nữa → 429;
    - link cũ → 400, link mới → 204.
  - Đã xác minh rồi mà resend → `EMAIL_ALREADY_VERIFIED`.
  - Quên mật khẩu với email không tồn tại → 204 và `sent.length = 0`.
  - Reset mật khẩu:
    - mật khẩu cũ → 401, mật khẩu mới → 200;
    - `emailVerified: true`;
    - refresh token cũ → 401.
  - Xin 2 link reset → link 1 chết; link 2 dùng lần đầu 204, lần hai 400.
  - `mailer.send` ném lỗi → register vẫn 201.

**Thử bằng tay:** chạy `pnpm dev`, gọi register, mở http://localhost:8025 thấy thư "Xác minh email của bạn".

<a id="p1-b6"></a>

## Bước 6. Phân quyền + rate limit

**Mục tiêu:**

- `GET /api/admin/users?q=&limit=&offset=` và `PATCH /api/admin/users/:id/role { role }`. Chỉ admin gọi được, user thường nhận 403.
- Login / register / quên mật khẩu... gọi quá `AUTH_RATE_LIMIT_MAX` lần trong 15 phút / IP → `429 TOO_MANY_REQUESTS`.

<a id="p1-b6-1"></a>

### 6.1. env

→ Code mẫu: [`.env.example`](#p2-b6-env-example) · [`env.ts`](#p2-b6-env)

- `AUTH_RATE_LIMIT_MAX`: số nguyên dương, mặc định `10`.
- `TRUST_PROXY`: số proxy đứng trước app, số nguyên ≥ 0, mặc định `0`. Chạy sau Caddy thì đặt `1`.

<a id="p1-b6-2"></a>

### 6.2. `src/middleware/auth.ts`: `requireRole(...roles)`

[→ Code mẫu](#p2-b6-auth)

- **Nhận:** `...roles: Role[]`.
- **Trả về:** một middleware. Đặt **sau** `requireAuth`.
- **Làm thế nào:**
  - Không có `req.auth` → `UnauthorizedError` (`401 UNAUTHORIZED`).
  - `role` trong `req.auth` không nằm trong `roles` → `ForbiddenError` (`403 FORBIDDEN`).
  - Còn lại → `next()`. Lỗi cũng đi qua `next(err)`.
- `role` lấy từ access token. Admin đổi quyền một user thì quyền mới có hiệu lực **sau lần refresh tới của user đó** (tối đa 15 phút).

<a id="p1-b6-3"></a>

### 6.3. `src/middleware/rate-limit.ts`: `authRateLimit(max)`

[→ Code mẫu](#p2-b6-rate-limit)

- **Trả về:** middleware của `express-rate-limit`, cấu hình:
  - cửa sổ (`windowMs`) 15 phút, `limit` = `max`;
  - `standardHeaders` bản `draft-8`: trả header `RateLimit` để client biết còn bao nhiêu lượt; tắt `legacyHeaders`;
  - `handler`: gọi `next` với một `TooManyRequestsError` (`429 TOO_MANY_REQUESTS`). Mặc định thư viện trả text, chuyển sang `errorHandler` để lỗi có cùng dạng JSON với mọi lỗi khác.
- **Gắn vào route:**
  - **Có:** `register`, `login`, `email/verify`, `password/forgot`, `password/reset` (và các route đăng nhập ở phase sau).
  - **Không:** `refresh`. App gọi refresh thường xuyên, dính rate limit thì người dùng bị đăng xuất.

<a id="p1-b6-4"></a>

### 6.4. `auth.routes.ts`

[→ Code mẫu](#p2-b6-auth-routes)

`authRouter` nhận thêm tham số thứ 2 `opts` có field `rateLimitMax`. Đầu hàm tạo `limit` bằng `authRateLimit(opts.rateLimitMax)`, rồi gắn `limit` làm middleware đứng trước handler của các route ở danh sách "Có" (6.3). Tạo limiter **bên trong hàm**, không tạo ở cấp module. Lý do: mỗi app có bộ đếm riêng, nên test nào tạo app với giới hạn 3 thì không ảnh hưởng test khác.

<a id="p1-b6-5"></a>

### 6.5. `users.repo.ts`: `setRole`, `list`

[→ Code mẫu](#p2-b6-users-repo)

Cả 2 hàm chạy trên `pool`.

**`setRole(id, role)`**

- **Trả về:** `UserRow` sau khi sửa, hoặc `undefined` nếu không có user.
- **Làm thế nào:** `UPDATE` cột `role` và `updated_at`, `RETURNING *`.

**`list({ limit, offset, q? })`**

- **Trả về:** `{ items, total }`: `items` là `UserRow[]` của trang hiện tại, `total` là tổng số dòng khớp điều kiện (không bị `limit` cắt).
- **Làm thế nào:**
  1. Một điều kiện lọc dùng chung cho 2 câu: tìm `q` trong **email hoặc tên**, không phân biệt hoa thường, bằng `strpos(lower(email), lower($1)) > 0`. `q` không có thì truyền `null`, và điều kiện bắt đầu bằng `$1::text IS NULL OR ...` để lấy hết.
  2. Câu lấy trang: mới tạo lên đầu, áp `LIMIT`/`OFFSET`. Câu đếm: `count(*)` ép về `int` (mặc định `pg` trả `bigint` thành chuỗi).
  3. Chạy 2 câu song song bằng `Promise.all`. Không có dòng đếm thì `total` = 0.
- **Vì sao không dùng `LIKE '%' || q || '%'`:** người dùng gõ `%` hay `_` sẽ thành ký tự đại diện, phải escape. `strpos` tìm chuỗi con đúng nghĩa đen.

<a id="p1-b6-6"></a>

### 6.6. `src/modules/admin/admin.routes.ts`: `adminRouter()`

[→ Code mẫu](#p2-b6-admin-routes)

Schema khai báo đầu file:

- `listQuery`: `limit` số nguyên 1–100, mặc định 20; `offset` số nguyên ≥ 0, mặc định 0; `q` không bắt buộc, trim, 1–100 ký tự. Số phải dùng `z.coerce.number()` vì query string luôn là chuỗi.
- `idParam`: `id` là UUID.
- `roleBody`: `role` là `user` hoặc `admin`.

Router (không có service, gọi thẳng `usersRepo`):

- Gắn `requireAuth` rồi `requireRole("admin")` cho cả router.
- `GET /users`: parse `req.query` bằng `listQuery` → `usersRepo.list` → trả `{ items, total }`, mỗi item đi qua `toPublicUser`.
- `PATCH /users/:id/role`:
  1. Parse params bằng `idParam`, body bằng `roleBody`.
  2. `id` trùng `userId` của chính admin đang gọi (`currentAuth(req)`) → `400 CANNOT_CHANGE_OWN_ROLE`, để tránh hệ thống không còn admin nào.
  3. `usersRepo.setRole`. Trả `undefined` → `404 USER_NOT_FOUND`.
  4. Trả user qua `toPublicUser`.

<a id="p1-b6-7"></a>

### 6.7. `app.ts`

[→ Code mẫu](#p2-b6-app)

- Đặt `trust proxy` = `TRUST_PROXY` ngay sau dòng tắt `x-powered-by`.
- `AppDeps` thêm `authRateLimitMax`. Trong `createApp`, lấy từ `overrides`, không có thì dùng `AUTH_RATE_LIMIT_MAX` (test truyền số nhỏ).
- Truyền `rateLimitMax` = `deps.authRateLimitMax` vào `authRouter`.
- Mount `adminRouter()` ở `/api/admin`.
- `tests/helpers.ts`: `testApp` nhận `overrides` (một phần của `AppDeps`, mặc định rỗng) và trộn vào cùng `mailer` khi gọi `createApp`.

**Tạo admin đầu tiên:** chưa có admin nào để cấp quyền, nên làm bằng tay trong DB:

```bash
docker compose exec db psql -U app -d auth -c "UPDATE users SET role='admin' WHERE email='ban@aihay.vn';"
```

Sau đó người đó gọi `/auth/refresh` (hoặc đăng nhập lại) để access token mang `role: admin`.

**Cạm bẫy:**

- **Chạy sau Caddy mà để `TRUST_PROXY=0`** → `req.ip` của mọi request đều là IP của Caddy → tất cả người dùng chung 1 bộ đếm → 10 người login là cả hệ thống bị chặn.
- **Đặt `TRUST_PROXY` lớn hơn số proxy thật** → kẻ gian tự gửi header `X-Forwarded-For: <ip bất kỳ>` để đổi IP và qua mặt rate limit.
- Store của rate limit nằm trong RAM: restart là reset, chạy nhiều instance thì mỗi instance đếm riêng. Xem [Mở rộng sau](04-ZALO-MINI-APP.md#mo-rong).

<a id="p1-b6-test"></a>

**Test (`tests/admin.test.ts`):**

→ Code mẫu: [`tests/helpers.ts`](#p2-b6-test-helpers) · [`tests/admin.test.ts`](#p2-b6-test-admin)

- `helpers.ts`: thêm `makeAdmin(app, u)`: sửa `role` của user thành `admin` thẳng trong DB → `POST /api/auth/refresh` bằng refresh token của user → trả chuỗi `Bearer <accessToken mới>`.
- User thường gọi `/api/admin/users` → 403.
- Admin xem danh sách: `total = 3`; `?q=BINH&limit=10` chỉ ra `binh@example.com` (không phân biệt hoa thường).
- Admin cấp quyền cho người khác → `role: admin`; tự đổi quyền mình → `CANNOT_CHANGE_OWN_ROLE`.
- `testApp({ authRateLimitMax: 3 })`: 3 lần login sai → 401, lần 4 → 429 `TOO_MANY_REQUESTS`, có header `ratelimit`.
- `authRateLimitMax: 1`: refresh 3 lần liền vẫn 200.

---

<a id="loi-hay-gap"></a>

# LỖI HAY GẶP (PHASE 1)

| Triệu chứng                                       | Nguyên nhân                                                         | Sửa                                                                                                        |
| ------------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `Invalid environment variables: JWT_SECRET ...`   | Thiếu hoặc ngắn hơn 32 ký tự                                        | Tạo bằng lệnh ở 2.1                                                                                        |
| `ECONNREFUSED :5435`                              | Chưa bật DB                                                         | `docker compose up -d`                                                                                     |
| `database "auth_test" does not exist`             | Chưa tạo DB test                                                    | Lệnh ở 0.4                                                                                                 |
| Test lúc pass lúc fail, lỗi kiểu dữ liệu biến mất | Các file test chạy song song, cùng `TRUNCATE` 1 DB                  | `fileParallelism: false` trong `vitest.config.mts`                                                         |
| Test treo không thoát                             | Pool chưa đóng                                                      | `afterAll(() => pool.end())`                                                                               |
| `invalid input syntax for type uuid` → 500        | Đưa chuỗi rác vào cột UUID                                          | Parse `:id` bằng `z.uuid()`; refresh token kiểm tra UUID trong `parseRefreshToken`                         |
| Đăng ký 2 lần cùng email, lần 2 ra 500            | Không bắt mã lỗi `23505`                                            | Bắt `23505` → `ConflictError`                                                                              |
| App bị đăng xuất liên tục                         | Client gọi refresh song song bằng cùng 1 token → bị coi là dùng lại | Single-flight refresh ở client (bước 3)                                                                    |
| Không thấy email                                  | Mailpit chưa chạy / sai `SMTP_PORT`                                 | `docker compose ps`, mở http://localhost:8025                                                              |
| `SMTP_SECURE=false` mà vẫn bật SSL                | Dùng `z.coerce.boolean()`                                           | Dùng `z.enum(["true","false"])` (5.1)                                                                      |
| Gmail SMTP báo `Invalid login`                    | Dùng mật khẩu Gmail thường                                          | Bật xác minh 2 bước, tạo **App Password**, `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_SECURE=true` |
| Mọi người dùng cùng dính 429                      | `TRUST_PROXY` sai khi chạy sau Caddy                                | `TRUST_PROXY=1`                                                                                            |

---

# PHẦN 2. CODE ĐÁP ÁN

Mỗi bước chỉ liệt kê file **mới hoặc có sửa**, nội dung là **cả file** tại thời điểm cuối bước đó. Test được thu gọn, bấm để mở.

<a id="p2-b1"></a>

## Bước 1. Khung server + DB

Thứ tự viết: `.env.example` → `src/config/env.ts` → `src/config/logger.ts` → `src/errors.ts` → `src/middleware/error-handler.ts` → `src/modules/health/health.routes.ts` → `src/db/pool.ts` → `src/db/migrate.ts` → `src/app.ts` → `src/server.ts`

<a id="p2-b1-env-example"></a>

**`.env.example`** · [↑ Hướng dẫn](#p1-b1-env-example)

```bash
NODE_ENV=development
PORT=3000
LOG_LEVEL=debug
CORS_ORIGIN=*
DATABASE_URL=postgres://app:app@localhost:5435/auth
```

<a id="p2-b1-env"></a>

**`src/config/env.ts`** · [↑ Hướng dẫn](#p1-b1-env)

```ts
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  CORS_ORIGIN: z.string().default("*"),
  DATABASE_URL: z.string().min(1),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error(
    "Invalid environment variables:",
    z.prettifyError(parsed.error),
  );
  process.exit(1);
}

export const env = parsed.data;
```

<a id="p2-b1-logger"></a>

**`src/config/logger.ts`** · [↑ Hướng dẫn](#p1-b1-logger)

```ts
import pino from "pino";
import { env } from "./env";

export const logger = pino({
  level: env.LOG_LEVEL,
  // Không bao giờ để mật khẩu / token lọt vào log.
  redact: [
    "req.headers.authorization",
    "*.password",
    "*.refreshToken",
    "*.token",
    "*.code",
  ],
  ...(env.NODE_ENV === "development"
    ? { transport: { target: "pino-pretty", options: { colorize: true } } }
    : {}),
});
```

<a id="p2-b1-errors"></a>

**`src/errors.ts`** · [↑ Hướng dẫn](#p1-b1-errors)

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

export class NotFoundError extends AppError {
  constructor(message = "Not found", code = "NOT_FOUND") {
    super(404, message, code);
  }
}
```

<a id="p2-b1-error-handler"></a>

**`src/middleware/error-handler.ts`** · [↑ Hướng dẫn](#p1-b1-error-handler)

```ts
import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { logger } from "@/config/logger";
import { AppError, NotFoundError } from "@/errors";

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new NotFoundError(`Route ${req.method} ${req.path} not found`));
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    res.status(422).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Validation failed",
        details: err.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      },
    });
    return;
  }
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: { code: err.code, message: err.message, details: err.details },
    });
    return;
  }
  // Body JSON hỏng: express.json() ném lỗi có status 400.
  if (err?.type === "entity.parse.failed") {
    res.status(400).json({
      error: { code: "INVALID_JSON", message: "Malformed JSON body" },
    });
    return;
  }
  logger.error({ err }, "Unhandled error");
  res.status(500).json({
    error: { code: "INTERNAL_ERROR", message: "Internal server error" },
  });
};
```

<a id="p2-b1-health"></a>

**`src/modules/health/health.routes.ts`** · [↑ Hướng dẫn](#p1-b1-health)

```ts
import { Router } from "express";

export const healthRouter = Router();

healthRouter.get("/health", (_req, res) => {
  res.json({ status: "ok", uptime: process.uptime() });
});
```

<a id="p2-b1-pool"></a>

**`src/db/pool.ts`** · [↑ Hướng dẫn](#p1-b1-pool)

```ts
import pg from "pg";
import { env } from "@/config/env";
import { logger } from "@/config/logger";

export const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  max: 10,
  connectionTimeoutMillis: 5_000,
  statement_timeout: 10_000,
});

pool.on("error", (err) =>
  logger.error({ err }, "Unexpected idle PostgreSQL client error"),
);

/** Cả `pool` lẫn 1 client đang trong transaction đều có `.query()`. Repo nhận kiểu này. */
export type Db = Pick<pg.Pool, "query">;

/** Chạy `fn` trong 1 transaction: lỗi ở bất kỳ câu nào thì ROLLBACK toàn bộ. */
export async function withTransaction<T>(
  fn: (tx: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
```

<a id="p2-b1-migrate"></a>

**`src/db/migrate.ts`** · [↑ Hướng dẫn](#p1-b1-migrate)

```ts
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { logger } from "@/config/logger";
import { pool } from "./pool";

const dir = path.resolve(process.cwd(), "migrations");

/** Chạy mỗi file *.sql trong migrations/ đúng 1 lần, theo thứ tự tên file. */
export async function migrate(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock(727275)"); // 2 instance khởi động cùng lúc không chạy trùng
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
    const { rows } = await client.query<{ name: string }>(
      "SELECT name FROM schema_migrations",
    );
    const applied = new Set(rows.map((r) => r.name));
    const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();

    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = await readFile(path.join(dir, file), "utf8");
      try {
        await client.query("BEGIN");
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations(name) VALUES ($1)", [
          file,
        ]);
        await client.query("COMMIT");
        logger.info({ file }, "Migration applied");
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      }
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock(727275)").catch(() => {});
    client.release();
  }
}
```

<a id="p2-b1-app"></a>

**`src/app.ts`** · [↑ Hướng dẫn](#p1-b1-app)

```ts
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env";
import { errorHandler, notFoundHandler } from "./middleware/error-handler";
import { healthRouter } from "./modules/health/health.routes";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN === "*" ? true : env.CORS_ORIGIN.split(","),
    }),
  );
  app.use(express.json({ limit: "10kb" }));

  app.use(healthRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
```

<a id="p2-b1-server"></a>

**`src/server.ts`** · [↑ Hướng dẫn](#p1-b1-server)

```ts
import { createApp } from "./app";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { migrate } from "./db/migrate";
import { pool } from "./db/pool";

async function main() {
  await migrate();

  const server = createApp().listen(env.PORT, () => {
    logger.info(`Server listening on :${env.PORT}`);
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, "Shutting down");
    server.close(async () => {
      await pool.end().catch(() => {});
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((err) => {
  logger.fatal({ err }, "Failed to start");
  process.exit(1);
});
```

<a id="p2-b1-test"></a>

[↑ Hướng dẫn](#p1-b1-test)

<details><summary><code>tests/app.test.ts</code></summary>

```ts
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "@/app";

describe("app", () => {
  it("GET /health -> 200", async () => {
    const res = await request(createApp()).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
  });

  it("route lạ -> 404 JSON", async () => {
    const res = await request(createApp()).get("/khong-co");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });

  it("body JSON hỏng -> 400 INVALID_JSON", async () => {
    const res = await request(createApp())
      .post("/health")
      .set("Content-Type", "application/json")
      .send("{oops");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_JSON");
  });
});
```

</details>

<a id="p2-b2"></a>

## Bước 2. Đăng ký, đăng nhập, phiên, GET /me

Thứ tự viết: `.env.example` → `src/config/env.ts` → `src/errors.ts` → `migrations/001_users_sessions.sql` → `src/lib/password.ts` → `src/lib/crypto.ts` → `src/modules/users/users.repo.ts` → `src/modules/auth/tokens.ts` → `src/modules/auth/sessions.repo.ts` → `src/modules/auth/session.service.ts` → `src/types/express.d.ts` → `src/middleware/auth.ts` → `src/modules/auth/auth.schema.ts` → `src/modules/auth/auth.service.ts` → `src/modules/auth/auth.routes.ts` → `src/modules/me/me.service.ts` → `src/modules/me/me.routes.ts` → `src/app.ts`

<a id="p2-b2-env-example"></a>

**`.env.example`** · [↑ Hướng dẫn](#p1-b2-1)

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
```

<a id="p2-b2-env"></a>

**`src/config/env.ts`** · [↑ Hướng dẫn](#p1-b2-1)

```ts
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  CORS_ORIGIN: z.string().default("*"),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, "JWT_SECRET phải dài ít nhất 32 ký tự"),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error(
    "Invalid environment variables:",
    z.prettifyError(parsed.error),
  );
  process.exit(1);
}

export const env = parsed.data;
```

<a id="p2-b2-errors"></a>

**`src/errors.ts`** · [↑ Hướng dẫn](#p1-b2-2)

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
```

<a id="p2-b2-001-users-sessions"></a>

**`migrations/001_users_sessions.sql`** · [↑ Hướng dẫn](#p1-b2-3)

```sql
CREATE TABLE users (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email             TEXT NOT NULL UNIQUE,          -- luôn lưu chữ thường
  email_verified_at TIMESTAMPTZ,                   -- NULL = chưa xác minh
  password_hash     TEXT NOT NULL,
  name              TEXT NOT NULL,
  avatar_url        TEXT,
  role              TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 1 dòng = 1 thiết bị đang đăng nhập. Refresh token = "<id>.<secret>", chỉ lưu hash của secret.
CREATE TABLE sessions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash    TEXT NOT NULL,
  user_agent    TEXT,
  ip            TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at    TIMESTAMPTZ NOT NULL,
  revoked_at    TIMESTAMPTZ                        -- NULL = còn hiệu lực
);

CREATE INDEX sessions_user_active ON sessions (user_id) WHERE revoked_at IS NULL;
```

<a id="p2-b2-password"></a>

**`src/lib/password.ts`** · [↑ Hướng dẫn](#p1-b2-4)

```ts
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// scrypt chạy trong thread pool của libuv nên KHÔNG chặn event loop.
// Tham số theo khuyến nghị OWASP: N=2^15, r=8, p=1 (~32MB RAM, ~50-100ms mỗi lần băm).
const KEY_LEN = 64;
const PARAMS = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_LEN, PARAMS, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

/** Trả về chuỗi `scrypt:<salt hex>:<hash hex>` để lưu vào cột password_hash. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return `scrypt:${salt.toString("hex")}:${key.toString("hex")}`;
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const [scheme, saltHex, keyHex] = stored.split(":");
  if (scheme !== "scrypt" || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, "hex");
  const actual = await derive(password, Buffer.from(saltHex, "hex"));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

// Hash của một mật khẩu giả. Email không tồn tại thì vẫn verify với hash này,
// để thời gian trả lời giống hệt trường hợp sai mật khẩu (không dò được email nào có tài khoản).
export const DUMMY_PASSWORD_HASH = hashPassword("dummy-password-for-timing");
```

<a id="p2-b2-crypto"></a>

**`src/lib/crypto.ts`** · [↑ Hướng dẫn](#p1-b2-5)

```ts
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** Chuỗi ngẫu nhiên an toàn, dùng được trong URL. 32 byte = 43 ký tự. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** Token sinh ngẫu nhiên đủ dài thì chỉ cần SHA-256 (không cần scrypt như mật khẩu). */
export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** So sánh 2 chuỗi trong thời gian cố định, tránh lộ thông tin qua thời gian phản hồi. */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
```

<a id="p2-b2-users-repo"></a>

**`src/modules/users/users.repo.ts`** · [↑ Hướng dẫn](#p1-b2-6)

```ts
import { type Db, pool } from "@/db/pool";

export type Role = "user" | "admin";

export interface UserRow {
  id: string;
  email: string;
  email_verified_at: Date | null;
  password_hash: string;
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
    createdAt: u.created_at,
  };
}
export type PublicUser = ReturnType<typeof toPublicUser>;

export const usersRepo = {
  async findById(id: string, db: Db = pool): Promise<UserRow | undefined> {
    const { rows } = await db.query<UserRow>(
      "SELECT * FROM users WHERE id = $1",
      [id],
    );
    return rows[0];
  },

  async findByEmail(
    email: string,
    db: Db = pool,
  ): Promise<UserRow | undefined> {
    const { rows } = await db.query<UserRow>(
      "SELECT * FROM users WHERE email = $1",
      [email],
    );
    return rows[0];
  },

  async create(
    input: { email: string; passwordHash: string; name: string },
    db: Db = pool,
  ): Promise<UserRow> {
    const { rows } = await db.query<UserRow>(
      "INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3) RETURNING *",
      [input.email, input.passwordHash, input.name],
    );
    return rows[0] as UserRow;
  },
};
```

<a id="p2-b2-tokens"></a>

**`src/modules/auth/tokens.ts`** · [↑ Hướng dẫn](#p1-b2-7)

```ts
import jwt from "jsonwebtoken";
import { env } from "@/config/env";
import { randomToken } from "@/lib/crypto";
import type { Role } from "@/modules/users/users.repo";

/** Thông tin nằm trong access token. `sid` = id dòng sessions, dùng cho "thiết bị hiện tại". */
export interface AccessClaims {
  userId: string;
  sessionId: string;
  role: Role;
}

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number; // số giây access token còn sống
}

export const accessTtlSeconds = () => env.ACCESS_TOKEN_TTL_MINUTES * 60;

export function signAccessToken(c: AccessClaims): string {
  return jwt.sign({ sid: c.sessionId, role: c.role }, env.JWT_SECRET, {
    subject: c.userId,
    algorithm: "HS256",
    expiresIn: accessTtlSeconds(),
  });
}

/** Trả về claims, hoặc `null` nếu token sai chữ ký / hết hạn / sai dạng. */
export function verifyAccessToken(token: string): AccessClaims | null {
  try {
    // Chỉ định rõ algorithms: chặn tấn công đổi "alg" trong header (vd "none").
    const p = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] });
    if (typeof p === "string" || !p.sub || typeof p.sid !== "string")
      return null;
    if (p.role !== "user" && p.role !== "admin") return null;
    return { userId: p.sub, sessionId: p.sid, role: p.role };
  } catch {
    return null;
  }
}

/** Refresh token = "<sessionId>.<secret>". Gắn sessionId vào để tra DB bằng khoá chính. */
export function newRefreshSecret(): string {
  return randomToken(32);
}

export function formatRefreshToken(sessionId: string, secret: string): string {
  return `${sessionId}.${secret}`;
}

export function parseRefreshToken(
  token: string,
): { sessionId: string; secret: string } | null {
  const [sessionId, secret, ...rest] = token.split(".");
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!sessionId || !secret || rest.length > 0 || !uuid.test(sessionId))
    return null;
  return { sessionId, secret };
}
```

<a id="p2-b2-sessions-repo"></a>

**`src/modules/auth/sessions.repo.ts`** · [↑ Hướng dẫn](#p1-b2-8)

```ts
import { type Db, pool } from "@/db/pool";

export interface SessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  user_agent: string | null;
  ip: string | null;
  created_at: Date;
  last_used_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
}

export const sessionsRepo = {
  async create(
    input: {
      userId: string;
      tokenHash: string;
      userAgent?: string;
      ip?: string;
      ttlDays: number;
    },
    db: Db = pool,
  ): Promise<SessionRow> {
    const { rows } = await db.query<SessionRow>(
      `INSERT INTO sessions (user_id, token_hash, user_agent, ip, expires_at)
       VALUES ($1, $2, $3, $4, now() + make_interval(days => $5))
       RETURNING *`,
      [
        input.userId,
        input.tokenHash,
        input.userAgent ?? null,
        input.ip ?? null,
        input.ttlDays,
      ],
    );
    return rows[0] as SessionRow;
  },
};
```

<a id="p2-b2-session-service"></a>

**`src/modules/auth/session.service.ts`** · [↑ Hướng dẫn](#p1-b2-9)

```ts
import { env } from "@/config/env";
import { type Db, pool } from "@/db/pool";
import { sha256 } from "@/lib/crypto";
import type { UserRow } from "@/modules/users/users.repo";
import { sessionsRepo } from "./sessions.repo";
import {
  accessTtlSeconds,
  formatRefreshToken,
  newRefreshSecret,
  signAccessToken,
  type Tokens,
} from "./tokens";

/** Thông tin thiết bị, lấy từ request. Hiện trong danh sách thiết bị. */
export interface ClientInfo {
  userAgent?: string;
  ip?: string;
}

/** Tạo 1 phiên mới (1 thiết bị) cho user và cấp cặp token. */
export async function startSession(
  user: Pick<UserRow, "id" | "role">,
  client: ClientInfo,
  db: Db = pool,
): Promise<Tokens> {
  const secret = newRefreshSecret();
  const session = await sessionsRepo.create(
    {
      userId: user.id,
      tokenHash: sha256(secret),
      userAgent: client.userAgent?.slice(0, 255),
      ip: client.ip,
      ttlDays: env.REFRESH_TOKEN_TTL_DAYS,
    },
    db,
  );
  return {
    accessToken: signAccessToken({
      userId: user.id,
      sessionId: session.id,
      role: user.role,
    }),
    refreshToken: formatRefreshToken(session.id, secret),
    expiresIn: accessTtlSeconds(),
  };
}
```

<a id="p2-b2-express-d"></a>

**`src/types/express.d.ts`** · [↑ Hướng dẫn](#p1-b2-10)

```ts
import type { AccessClaims } from "@/modules/auth/tokens";

declare global {
  namespace Express {
    interface Request {
      /** Có giá trị sau khi qua `requireAuth`. */
      auth?: AccessClaims;
    }
  }
}
```

<a id="p2-b2-auth"></a>

**`src/middleware/auth.ts`** · [↑ Hướng dẫn](#p1-b2-10)

```ts
import type { Request, RequestHandler } from "express";
import { UnauthorizedError } from "@/errors";
import type { ClientInfo } from "@/modules/auth/session.service";
import { type AccessClaims, verifyAccessToken } from "@/modules/auth/tokens";

/** Đọc `Authorization: Bearer <accessToken>`, hợp lệ thì gắn `req.auth`. */
export const requireAuth: RequestHandler = (req, _res, next) => {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
  if (!token) return next(new UnauthorizedError("Missing bearer token"));
  const claims = verifyAccessToken(token);
  if (!claims)
    return next(
      new UnauthorizedError("Invalid or expired token", "INVALID_TOKEN"),
    );
  req.auth = claims;
  next();
};

/** Dùng trong handler đã qua `requireAuth`, tránh phải viết `req.auth!`. */
export function currentAuth(req: Request): AccessClaims {
  if (!req.auth) throw new UnauthorizedError();
  return req.auth;
}

export function clientInfo(req: Request): ClientInfo {
  return { userAgent: req.get("user-agent"), ip: req.ip };
}
```

<a id="p2-b2-auth-schema"></a>

**`src/modules/auth/auth.schema.ts`** · [↑ Hướng dẫn](#p1-b2-11)

```ts
import { z } from "zod";

const email = z
  .email()
  .max(254)
  .transform((e) => e.toLowerCase());
export const passwordSchema = z.string().min(8).max(128);

export const registerSchema = z.object({
  email,
  password: passwordSchema,
  name: z.string().trim().min(1).max(100),
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(128),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
```

<a id="p2-b2-auth-service"></a>

**`src/modules/auth/auth.service.ts`** · [↑ Hướng dẫn](#p1-b2-12)

```ts
import { ConflictError, UnauthorizedError } from "@/errors";
import {
  DUMMY_PASSWORD_HASH,
  hashPassword,
  verifyPassword,
} from "@/lib/password";
import { toPublicUser, usersRepo } from "@/modules/users/users.repo";
import type { LoginInput, RegisterInput } from "./auth.schema";
import { type ClientInfo, startSession } from "./session.service";

const PG_UNIQUE_VIOLATION = "23505";

export class AuthService {
  async register(input: RegisterInput, client: ClientInfo) {
    const passwordHash = await hashPassword(input.password);
    try {
      const user = await usersRepo.create({
        email: input.email,
        passwordHash,
        name: input.name,
      });
      return {
        user: toPublicUser(user),
        tokens: await startSession(user, client),
      };
    } catch (err) {
      // Dựa vào UNIQUE của DB (an toàn khi 2 request đăng ký cùng lúc), không check-rồi-insert.
      if ((err as { code?: string }).code === PG_UNIQUE_VIOLATION) {
        throw new ConflictError("Email already registered", "EMAIL_TAKEN");
      }
      throw err;
    }
  }

  async login(input: LoginInput, client: ClientInfo) {
    const user = await usersRepo.findByEmail(input.email);
    // Email không tồn tại vẫn băm 1 lần -> thời gian trả lời như sai mật khẩu.
    const ok = await verifyPassword(
      input.password,
      user?.password_hash ?? (await DUMMY_PASSWORD_HASH),
    );
    // Cùng 1 lỗi cho "sai email" và "sai mật khẩu": không cho biết email nào đã đăng ký.
    if (!user || !ok)
      throw new UnauthorizedError(
        "Invalid email or password",
        "INVALID_CREDENTIALS",
      );
    return {
      user: toPublicUser(user),
      tokens: await startSession(user, client),
    };
  }
}
```

<a id="p2-b2-auth-routes"></a>

**`src/modules/auth/auth.routes.ts`** · [↑ Hướng dẫn](#p1-b2-13)

```ts
import { Router } from "express";
import { clientInfo } from "@/middleware/auth";
import { loginSchema, registerSchema } from "./auth.schema";
import type { AuthService } from "./auth.service";

export function authRouter(service: AuthService) {
  const r = Router();

  r.post("/register", async (req, res) => {
    res
      .status(201)
      .json(
        await service.register(registerSchema.parse(req.body), clientInfo(req)),
      );
  });

  r.post("/login", async (req, res) => {
    res.json(await service.login(loginSchema.parse(req.body), clientInfo(req)));
  });

  return r;
}
```

<a id="p2-b2-me-service"></a>

**`src/modules/me/me.service.ts`** · [↑ Hướng dẫn](#p1-b2-14)

```ts
import { NotFoundError } from "@/errors";
import { toPublicUser, usersRepo } from "@/modules/users/users.repo";

export class MeService {
  async getProfile(userId: string) {
    const user = await usersRepo.findById(userId);
    // Token còn hạn nhưng user đã bị xoá.
    if (!user) throw new NotFoundError("User not found", "USER_NOT_FOUND");
    return toPublicUser(user);
  }
}
```

<a id="p2-b2-me-routes"></a>

**`src/modules/me/me.routes.ts`** · [↑ Hướng dẫn](#p1-b2-14)

```ts
import { Router } from "express";
import { currentAuth, requireAuth } from "@/middleware/auth";
import type { MeService } from "./me.service";

export function meRouter(service: MeService) {
  const r = Router();
  r.use(requireAuth); // mọi route /me đều cần đăng nhập

  r.get("/", async (req, res) => {
    res.json(await service.getProfile(currentAuth(req).userId));
  });

  return r;
}
```

<a id="p2-b2-app"></a>

**`src/app.ts`** · [↑ Hướng dẫn](#p1-b2-15)

```ts
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env";
import { errorHandler, notFoundHandler } from "./middleware/error-handler";
import { authRouter } from "./modules/auth/auth.routes";
import { AuthService } from "./modules/auth/auth.service";
import { healthRouter } from "./modules/health/health.routes";
import { meRouter } from "./modules/me/me.routes";
import { MeService } from "./modules/me/me.service";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN === "*" ? true : env.CORS_ORIGIN.split(","),
    }),
  );
  app.use(express.json({ limit: "10kb" }));

  app.use(healthRouter);
  app.use("/api/auth", authRouter(new AuthService()));
  app.use("/api/me", meRouter(new MeService()));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
```

<a id="p2-b2-test-helpers"></a>

[↑ Hướng dẫn](#p1-b2-test)

<details><summary><code>tests/helpers.ts</code></summary>

```ts
import request from "supertest";
import type { createApp } from "@/app";
import { pool } from "@/db/pool";

type App = ReturnType<typeof createApp>;

/** Xoá sạch dữ liệu giữa các test. CASCADE xoá luôn bảng con. */
export async function resetDb() {
  await pool.query("TRUNCATE users CASCADE");
}

let seq = 0;
export async function registerUser(
  app: App,
  overrides: Record<string, string> = {},
) {
  seq += 1;
  const body = {
    email: `user${seq}@example.com`,
    password: "secret-123",
    name: "An",
    ...overrides,
  };
  const res = await request(app).post("/api/auth/register").send(body);
  if (res.status !== 201)
    throw new Error(`register failed: ${JSON.stringify(res.body)}`);
  return {
    ...body,
    user: res.body.user,
    tokens: res.body.tokens,
    bearer: `Bearer ${res.body.tokens.accessToken}`,
  };
}
```

</details>

<a id="p2-b2-test-auth"></a>

[↑ Hướng dẫn](#p1-b2-test)

<details><summary><code>tests/auth.test.ts</code></summary>

```ts
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "@/app";
import { migrate } from "@/db/migrate";
import { pool } from "@/db/pool";
import { registerUser, resetDb } from "./helpers";

const app = createApp();
beforeAll(() => migrate());
beforeEach(() => resetDb());
afterAll(() => pool.end());

describe("register", () => {
  it("201: trả user + cặp token, không trả password_hash", async () => {
    const res = await request(app).post("/api/auth/register").send({
      email: "An@Example.com",
      password: "secret-123",
      name: "  An  ",
    });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({
      email: "an@example.com",
      name: "An",
      emailVerified: false,
      role: "user",
    });
    expect(res.body.user.password_hash).toBeUndefined();
    expect(res.body.tokens.accessToken).toEqual(expect.any(String));
    expect(res.body.tokens.refreshToken).toMatch(/^[0-9a-f-]{36}\.[\w-]{43}$/);
    expect(res.body.tokens.expiresIn).toBe(900);
  });

  it("mật khẩu lưu dạng hash", async () => {
    await registerUser(app, { email: "a@example.com" });
    const { rows } = await pool.query("SELECT password_hash FROM users");
    expect(rows[0].password_hash).toMatch(/^scrypt:/);
  });

  it("email trùng (khác hoa thường) -> 409 EMAIL_TAKEN", async () => {
    await registerUser(app, { email: "a@example.com" });
    const res = await request(app)
      .post("/api/auth/register")
      .send({ email: "A@example.com", password: "secret-123", name: "B" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("EMAIL_TAKEN");
  });

  it("mật khẩu < 8 ký tự -> 422", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ email: "a@example.com", password: "123", name: "A" });
    expect(res.status).toBe(422);
    expect(res.body.error.details[0].path).toBe("password");
  });
});

describe("login", () => {
  it("đúng -> 200 + token, mỗi lần login là 1 session mới", async () => {
    const u = await registerUser(app);
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: u.email, password: u.password });
    expect(res.status).toBe(200);
    expect(res.body.user.id).toBe(u.user.id);
    const { rows } = await pool.query(
      "SELECT count(*)::int AS n FROM sessions",
    );
    expect(rows[0].n).toBe(2); // register + login
  });

  it("sai mật khẩu và email không tồn tại -> cùng 1 lỗi 401", async () => {
    const u = await registerUser(app);
    const wrongPass = await request(app)
      .post("/api/auth/login")
      .send({ email: u.email, password: "wrong-pass" });
    const noUser = await request(app)
      .post("/api/auth/login")
      .send({ email: "nobody@example.com", password: "wrong-pass" });
    expect(wrongPass.status).toBe(401);
    expect(noUser.status).toBe(401);
    expect(wrongPass.body).toEqual(noUser.body);
  });
});

describe("GET /api/me", () => {
  it("có token -> profile", async () => {
    const u = await registerUser(app);
    const res = await request(app)
      .get("/api/me")
      .set("Authorization", u.bearer);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: u.user.id, email: u.email });
  });

  it("không có token -> 401", async () => {
    const res = await request(app).get("/api/me");
    expect(res.status).toBe(401);
  });

  it("token sai chữ ký / hết hạn / alg none -> 401 INVALID_TOKEN", async () => {
    const u = await registerUser(app);
    const claims = { sid: "x", role: "user" };
    const badSig = jwt.sign(claims, "another-secret-another-secret-12345", {
      subject: u.user.id,
    });
    const expired = jwt.sign(claims, process.env.JWT_SECRET as string, {
      subject: u.user.id,
      expiresIn: -1,
    });
    const none = jwt.sign(claims, "", {
      subject: u.user.id,
      algorithm: "none",
    });
    for (const t of [badSig, expired, none, "rac"]) {
      const res = await request(app)
        .get("/api/me")
        .set("Authorization", `Bearer ${t}`);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("INVALID_TOKEN");
    }
  });

  it("user đã bị xoá -> 404", async () => {
    const u = await registerUser(app);
    await pool.query("DELETE FROM users");
    const res = await request(app)
      .get("/api/me")
      .set("Authorization", u.bearer);
    expect(res.status).toBe(404);
  });
});
```

</details>

<a id="p2-b3"></a>

## Bước 3. Refresh xoay vòng, logout, quản lý thiết bị

Thứ tự viết: `src/modules/auth/sessions.repo.ts` → `src/modules/auth/session.service.ts` → `src/modules/auth/auth.schema.ts` → `src/modules/auth/auth.routes.ts` → `src/modules/me/me.service.ts` → `src/modules/me/me.routes.ts`

<a id="p2-b3-sessions-repo"></a>

**`src/modules/auth/sessions.repo.ts`** · [↑ Hướng dẫn](#p1-b3-1)

```ts
import { type Db, pool } from "@/db/pool";
import type { Role } from "@/modules/users/users.repo";

export interface SessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  user_agent: string | null;
  ip: string | null;
  created_at: Date;
  last_used_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
}

export const sessionsRepo = {
  async create(
    input: {
      userId: string;
      tokenHash: string;
      userAgent?: string;
      ip?: string;
      ttlDays: number;
    },
    db: Db = pool,
  ): Promise<SessionRow> {
    const { rows } = await db.query<SessionRow>(
      `INSERT INTO sessions (user_id, token_hash, user_agent, ip, expires_at)
       VALUES ($1, $2, $3, $4, now() + make_interval(days => $5))
       RETURNING *`,
      [
        input.userId,
        input.tokenHash,
        input.userAgent ?? null,
        input.ip ?? null,
        input.ttlDays,
      ],
    );
    return rows[0] as SessionRow;
  },

  async findById(id: string): Promise<SessionRow | undefined> {
    const { rows } = await pool.query<SessionRow>(
      "SELECT * FROM sessions WHERE id = $1",
      [id],
    );
    return rows[0];
  },

  /**
   * Đổi hash cũ -> hash mới trong 1 câu UPDATE (compare-and-swap).
   * Chỉ thành công khi hash cũ khớp + phiên còn sống. 2 request dùng cùng 1 token
   * chạy song song thì chỉ 1 cái thắng. Trả kèm role mới nhất của user.
   */
  async rotate(input: {
    id: string;
    oldHash: string;
    newHash: string;
    ip?: string;
    ttlDays: number;
  }): Promise<(SessionRow & { role: Role }) | undefined> {
    const { rows } = await pool.query<SessionRow & { role: Role }>(
      `UPDATE sessions s
          SET token_hash = $3, last_used_at = now(), ip = COALESCE($4, s.ip),
              expires_at = now() + make_interval(days => $5)
         FROM users u
        WHERE s.id = $1 AND s.token_hash = $2 AND u.id = s.user_id
          AND s.revoked_at IS NULL AND s.expires_at > now()
       RETURNING s.*, u.role`,
      [input.id, input.oldHash, input.newHash, input.ip ?? null, input.ttlDays],
    );
    return rows[0];
  },

  /** Thu hồi 1 phiên. Truyền `userId` để user chỉ thu hồi được phiên của chính mình. */
  async revoke(id: string, userId?: string): Promise<boolean> {
    const { rowCount } = await pool.query(
      `UPDATE sessions SET revoked_at = now()
        WHERE id = $1 AND ($2::uuid IS NULL OR user_id = $2) AND revoked_at IS NULL`,
      [id, userId ?? null],
    );
    return rowCount === 1;
  },

  /** Thu hồi mọi phiên của user, trừ `exceptId` (thường là thiết bị đang dùng). */
  async revokeAllForUser(
    userId: string,
    exceptId?: string,
    db: Db = pool,
  ): Promise<number> {
    const { rowCount } = await db.query(
      `UPDATE sessions SET revoked_at = now()
        WHERE user_id = $1 AND revoked_at IS NULL AND ($2::uuid IS NULL OR id <> $2)`,
      [userId, exceptId ?? null],
    );
    return rowCount ?? 0;
  },

  async listActive(userId: string): Promise<SessionRow[]> {
    const { rows } = await pool.query<SessionRow>(
      `SELECT * FROM sessions
        WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
        ORDER BY last_used_at DESC`,
      [userId],
    );
    return rows;
  },
};
```

<a id="p2-b3-session-service"></a>

**`src/modules/auth/session.service.ts`** · [↑ Hướng dẫn](#p1-b3-2)

```ts
import { env } from "@/config/env";
import { logger } from "@/config/logger";
import { type Db, pool } from "@/db/pool";
import { UnauthorizedError } from "@/errors";
import { sha256 } from "@/lib/crypto";
import type { UserRow } from "@/modules/users/users.repo";
import { sessionsRepo } from "./sessions.repo";
import {
  accessTtlSeconds,
  formatRefreshToken,
  newRefreshSecret,
  parseRefreshToken,
  signAccessToken,
  type Tokens,
} from "./tokens";

/** Thông tin thiết bị, lấy từ request. Hiện trong danh sách thiết bị. */
export interface ClientInfo {
  userAgent?: string;
  ip?: string;
}

const invalidRefresh = () =>
  new UnauthorizedError(
    "Invalid or expired refresh token",
    "INVALID_REFRESH_TOKEN",
  );

/** Tạo 1 phiên mới (1 thiết bị) cho user và cấp cặp token. */
export async function startSession(
  user: Pick<UserRow, "id" | "role">,
  client: ClientInfo,
  db: Db = pool,
): Promise<Tokens> {
  const secret = newRefreshSecret();
  const session = await sessionsRepo.create(
    {
      userId: user.id,
      tokenHash: sha256(secret),
      userAgent: client.userAgent?.slice(0, 255),
      ip: client.ip,
      ttlDays: env.REFRESH_TOKEN_TTL_DAYS,
    },
    db,
  );
  return {
    accessToken: signAccessToken({
      userId: user.id,
      sessionId: session.id,
      role: user.role,
    }),
    refreshToken: formatRefreshToken(session.id, secret),
    expiresIn: accessTtlSeconds(),
  };
}

/**
 * Đổi refresh token cũ lấy cặp token mới (xoay vòng). Token cũ hết dùng được ngay.
 * Token cũ bị dùng lại = có người khác đang giữ nó -> thu hồi luôn cả phiên.
 */
export async function refreshSession(
  refreshToken: string,
  client: ClientInfo,
): Promise<Tokens> {
  const parsed = parseRefreshToken(refreshToken);
  if (!parsed) throw invalidRefresh();

  const secret = newRefreshSecret();
  const rotated = await sessionsRepo.rotate({
    id: parsed.sessionId,
    oldHash: sha256(parsed.secret),
    newHash: sha256(secret),
    ip: client.ip,
    ttlDays: env.REFRESH_TOKEN_TTL_DAYS,
  });

  if (!rotated) {
    const session = await sessionsRepo.findById(parsed.sessionId);
    const alive =
      session && !session.revoked_at && session.expires_at > new Date();
    if (alive) {
      // Phiên còn sống nhưng hash không khớp: token này đã được xoay trước đó -> bị dùng lại.
      await sessionsRepo.revoke(session.id);
      logger.warn(
        { sessionId: session.id, userId: session.user_id },
        "Refresh token reuse detected",
      );
      throw new UnauthorizedError(
        "Refresh token reuse detected",
        "REFRESH_TOKEN_REUSED",
      );
    }
    throw invalidRefresh();
  }

  return {
    accessToken: signAccessToken({
      userId: rotated.user_id,
      sessionId: rotated.id,
      role: rotated.role,
    }),
    refreshToken: formatRefreshToken(rotated.id, secret),
    expiresIn: accessTtlSeconds(),
  };
}

/** Đăng xuất thiết bị đang giữ refresh token này. Token sai/đã thu hồi thì bỏ qua (idempotent). */
export async function endSession(refreshToken: string): Promise<void> {
  const parsed = parseRefreshToken(refreshToken);
  if (!parsed) return;
  const session = await sessionsRepo.findById(parsed.sessionId);
  // Phải khớp hash: biết mỗi sessionId (vd lộ qua log) không đủ để đăng xuất người khác.
  if (session && session.token_hash === sha256(parsed.secret)) {
    await sessionsRepo.revoke(session.id);
  }
}
```

<a id="p2-b3-auth-schema"></a>

**`src/modules/auth/auth.schema.ts`** · [↑ Hướng dẫn](#p1-b3-3)

```ts
import { z } from "zod";

const email = z
  .email()
  .max(254)
  .transform((e) => e.toLowerCase());
export const passwordSchema = z.string().min(8).max(128);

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

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
```

<a id="p2-b3-auth-routes"></a>

**`src/modules/auth/auth.routes.ts`** · [↑ Hướng dẫn](#p1-b3-3)

```ts
import { Router } from "express";
import { clientInfo } from "@/middleware/auth";
import { loginSchema, refreshSchema, registerSchema } from "./auth.schema";
import type { AuthService } from "./auth.service";
import { endSession, refreshSession } from "./session.service";

export function authRouter(service: AuthService) {
  const r = Router();

  r.post("/register", async (req, res) => {
    res
      .status(201)
      .json(
        await service.register(registerSchema.parse(req.body), clientInfo(req)),
      );
  });

  r.post("/login", async (req, res) => {
    res.json(await service.login(loginSchema.parse(req.body), clientInfo(req)));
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

  return r;
}
```

<a id="p2-b3-me-service"></a>

**`src/modules/me/me.service.ts`** · [↑ Hướng dẫn](#p1-b3-4)

```ts
import { NotFoundError } from "@/errors";
import { sessionsRepo } from "@/modules/auth/sessions.repo";
import { toPublicUser, usersRepo } from "@/modules/users/users.repo";

export class MeService {
  async getProfile(userId: string) {
    const user = await usersRepo.findById(userId);
    // Token còn hạn nhưng user đã bị xoá.
    if (!user) throw new NotFoundError("User not found", "USER_NOT_FOUND");
    return toPublicUser(user);
  }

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
    return {
      revoked: await sessionsRepo.revokeAllForUser(userId, currentSessionId),
    };
  }
}
```

<a id="p2-b3-me-routes"></a>

**`src/modules/me/me.routes.ts`** · [↑ Hướng dẫn](#p1-b3-4)

```ts
import { Router } from "express";
import { z } from "zod";
import { currentAuth, requireAuth } from "@/middleware/auth";
import type { MeService } from "./me.service";

const idParam = z.object({ id: z.uuid() });

export function meRouter(service: MeService) {
  const r = Router();
  r.use(requireAuth); // mọi route /me đều cần đăng nhập

  r.get("/", async (req, res) => {
    res.json(await service.getProfile(currentAuth(req).userId));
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
    await service.revokeSession(
      currentAuth(req).userId,
      idParam.parse(req.params).id,
    );
    res.status(204).end();
  });

  return r;
}
```

<a id="p2-b3-test-sessions"></a>

[↑ Hướng dẫn](#p1-b3-test)

<details><summary><code>tests/sessions.test.ts</code></summary>

```ts
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "@/app";
import { migrate } from "@/db/migrate";
import { pool } from "@/db/pool";
import { registerUser, resetDb } from "./helpers";

const app = createApp();
beforeAll(() => migrate());
beforeEach(() => resetDb());
afterAll(() => pool.end());

const refresh = (refreshToken: string) =>
  request(app).post("/api/auth/refresh").send({ refreshToken });

describe("refresh (xoay vòng)", () => {
  it("cấp cặp token mới, refresh token mới khác cái cũ", async () => {
    const u = await registerUser(app);
    const res = await refresh(u.tokens.refreshToken);
    expect(res.status).toBe(200);
    expect(res.body.tokens.refreshToken).not.toBe(u.tokens.refreshToken);
    // cùng 1 phiên (cùng thiết bị), chỉ đổi secret
    expect(res.body.tokens.refreshToken.split(".")[0]).toBe(
      u.tokens.refreshToken.split(".")[0],
    );
    const me = await request(app)
      .get("/api/me")
      .set("Authorization", `Bearer ${res.body.tokens.accessToken}`);
    expect(me.status).toBe(200);
  });

  it("dùng lại token cũ -> 401 REUSED, và token mới cũng chết theo", async () => {
    const u = await registerUser(app);
    const first = await refresh(u.tokens.refreshToken);
    const reused = await refresh(u.tokens.refreshToken);
    expect(reused.status).toBe(401);
    expect(reused.body.error.code).toBe("REFRESH_TOKEN_REUSED");
    const after = await refresh(first.body.tokens.refreshToken);
    expect(after.status).toBe(401);
  });

  it("2 request refresh cùng lúc bằng 1 token -> chỉ 1 cái thành công", async () => {
    const u = await registerUser(app);
    const results = await Promise.all([
      refresh(u.tokens.refreshToken),
      refresh(u.tokens.refreshToken),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
  });

  it("phiên hết hạn -> 401 INVALID_REFRESH_TOKEN", async () => {
    const u = await registerUser(app);
    await pool.query(
      "UPDATE sessions SET expires_at = now() - interval '1 second'",
    );
    const res = await refresh(u.tokens.refreshToken);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("INVALID_REFRESH_TOKEN");
  });

  it("token rác -> 401", async () => {
    for (const t of [
      "abc",
      "not-a-uuid.secret",
      "00000000-0000-0000-0000-000000000000.x",
    ]) {
      expect((await refresh(t)).status).toBe(401);
    }
  });

  it("role đổi trong DB -> access token mới mang role mới", async () => {
    const u = await registerUser(app);
    await pool.query("UPDATE users SET role = 'admin'");
    const res = await refresh(u.tokens.refreshToken);
    const payload = JSON.parse(
      Buffer.from(
        res.body.tokens.accessToken.split(".")[1],
        "base64url",
      ).toString(),
    );
    expect(payload.role).toBe("admin");
  });
});

describe("logout", () => {
  it("204, refresh token không dùng được nữa", async () => {
    const u = await registerUser(app);
    const res = await request(app)
      .post("/api/auth/logout")
      .send({ refreshToken: u.tokens.refreshToken });
    expect(res.status).toBe(204);
    expect((await refresh(u.tokens.refreshToken)).status).toBe(401);
  });

  it("token rác vẫn 204 (idempotent)", async () => {
    const res = await request(app)
      .post("/api/auth/logout")
      .send({ refreshToken: "rac" });
    expect(res.status).toBe(204);
  });
});

describe("quản lý thiết bị", () => {
  it("liệt kê phiên, đánh dấu phiên hiện tại", async () => {
    const u = await registerUser(app);
    await request(app)
      .post("/api/auth/login")
      .set("User-Agent", "iPhone")
      .send({ email: u.email, password: u.password });
    const res = await request(app)
      .get("/api/me/sessions")
      .set("Authorization", u.bearer);
    expect(res.body.items).toHaveLength(2);
    expect(
      res.body.items.filter((s: { current: boolean }) => s.current),
    ).toHaveLength(1);
    expect(
      res.body.items.map((s: { userAgent: string }) => s.userAgent),
    ).toContain("iPhone");
  });

  it("thu hồi 1 thiết bị -> refresh token của thiết bị đó chết", async () => {
    const u = await registerUser(app);
    const phone = await request(app)
      .post("/api/auth/login")
      .send({ email: u.email, password: u.password });
    const sid = phone.body.tokens.refreshToken.split(".")[0];
    const res = await request(app)
      .delete(`/api/me/sessions/${sid}`)
      .set("Authorization", u.bearer);
    expect(res.status).toBe(204);
    expect((await refresh(phone.body.tokens.refreshToken)).status).toBe(401);
    expect((await refresh(u.tokens.refreshToken)).status).toBe(200);
  });

  it("không thu hồi được phiên của người khác -> 404", async () => {
    const a = await registerUser(app);
    const b = await registerUser(app);
    const sid = b.tokens.refreshToken.split(".")[0];
    const res = await request(app)
      .delete(`/api/me/sessions/${sid}`)
      .set("Authorization", a.bearer);
    expect(res.status).toBe(404);
    expect((await refresh(b.tokens.refreshToken)).status).toBe(200);
  });

  it("đăng xuất thiết bị khác, giữ thiết bị hiện tại", async () => {
    const u = await registerUser(app);
    const other = await request(app)
      .post("/api/auth/login")
      .send({ email: u.email, password: u.password });
    const res = await request(app)
      .delete("/api/me/sessions")
      .set("Authorization", u.bearer);
    expect(res.body).toEqual({ revoked: 1 });
    expect((await refresh(other.body.tokens.refreshToken)).status).toBe(401);
    expect((await refresh(u.tokens.refreshToken)).status).toBe(200);
  });
});
```

</details>

<a id="p2-b4"></a>

## Bước 4. Sửa profile, đổi mật khẩu, xoá tài khoản

Thứ tự viết: `src/modules/users/users.repo.ts` → `src/modules/me/me.schema.ts` → `src/modules/me/me.service.ts` → `src/modules/me/me.routes.ts`

<a id="p2-b4-users-repo"></a>

**`src/modules/users/users.repo.ts`** · [↑ Hướng dẫn](#p1-b4-1)

```ts
import { type Db, pool } from "@/db/pool";

export type Role = "user" | "admin";

export interface UserRow {
  id: string;
  email: string;
  email_verified_at: Date | null;
  password_hash: string;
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
    createdAt: u.created_at,
  };
}
export type PublicUser = ReturnType<typeof toPublicUser>;

export const usersRepo = {
  async findById(id: string, db: Db = pool): Promise<UserRow | undefined> {
    const { rows } = await db.query<UserRow>(
      "SELECT * FROM users WHERE id = $1",
      [id],
    );
    return rows[0];
  },

  async findByEmail(
    email: string,
    db: Db = pool,
  ): Promise<UserRow | undefined> {
    const { rows } = await db.query<UserRow>(
      "SELECT * FROM users WHERE email = $1",
      [email],
    );
    return rows[0];
  },

  async create(
    input: { email: string; passwordHash: string; name: string },
    db: Db = pool,
  ): Promise<UserRow> {
    const { rows } = await db.query<UserRow>(
      "INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3) RETURNING *",
      [input.email, input.passwordHash, input.name],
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
      [
        id,
        input.name ?? null,
        input.avatarUrl !== undefined,
        input.avatarUrl ?? null,
      ],
    );
    return rows[0];
  },

  async updatePassword(
    id: string,
    passwordHash: string,
    db: Db = pool,
  ): Promise<void> {
    await db.query(
      "UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1",
      [id, passwordHash],
    );
  },

  /** Xoá hẳn. sessions (và các bảng con sau này) tự xoá theo nhờ ON DELETE CASCADE. */
  async delete(id: string): Promise<void> {
    await pool.query("DELETE FROM users WHERE id = $1", [id]);
  },
};
```

<a id="p2-b4-me-schema"></a>

**`src/modules/me/me.schema.ts`** · [↑ Hướng dẫn](#p1-b4-2)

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

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: passwordSchema,
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ["newPassword"],
    message: "New password must be different from the current one",
  });

export const deleteAccountSchema = z.object({
  password: z.string().min(1).max(128),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;
```

<a id="p2-b4-me-service"></a>

**`src/modules/me/me.service.ts`** · [↑ Hướng dẫn](#p1-b4-3)

```ts
import { withTransaction } from "@/db/pool";
import { NotFoundError, UnauthorizedError } from "@/errors";
import { hashPassword, verifyPassword } from "@/lib/password";
import { sessionsRepo } from "@/modules/auth/sessions.repo";
import {
  toPublicUser,
  type UserRow,
  usersRepo,
} from "@/modules/users/users.repo";
import type {
  ChangePasswordInput,
  DeleteAccountInput,
  UpdateProfileInput,
} from "./me.schema";

export class MeService {
  private async getUser(userId: string): Promise<UserRow> {
    const user = await usersRepo.findById(userId);
    // Token còn hạn nhưng user đã bị xoá.
    if (!user) throw new NotFoundError("User not found", "USER_NOT_FOUND");
    return user;
  }

  async getProfile(userId: string) {
    return toPublicUser(await this.getUser(userId));
  }

  async updateProfile(userId: string, input: UpdateProfileInput) {
    const user = await usersRepo.updateProfile(userId, input);
    if (!user) throw new NotFoundError("User not found", "USER_NOT_FOUND");
    return toPublicUser(user);
  }

  /** Đổi mật khẩu rồi đăng xuất mọi thiết bị khác (phòng trường hợp mật khẩu cũ đã lộ). */
  async changePassword(
    userId: string,
    currentSessionId: string,
    input: ChangePasswordInput,
  ) {
    const user = await this.getUser(userId);
    if (!(await verifyPassword(input.currentPassword, user.password_hash))) {
      throw new UnauthorizedError(
        "Current password is incorrect",
        "WRONG_PASSWORD",
      );
    }
    const hash = await hashPassword(input.newPassword);
    await withTransaction(async (tx) => {
      await usersRepo.updatePassword(userId, hash, tx);
      await sessionsRepo.revokeAllForUser(userId, currentSessionId, tx);
    });
  }

  /** Xoá tài khoản. Bắt nhập lại mật khẩu: ai cầm được access token cũng không xoá được. */
  async deleteAccount(userId: string, input: DeleteAccountInput) {
    const user = await this.getUser(userId);
    if (!(await verifyPassword(input.password, user.password_hash))) {
      throw new UnauthorizedError("Password is incorrect", "WRONG_PASSWORD");
    }
    await usersRepo.delete(userId);
  }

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
    return {
      revoked: await sessionsRepo.revokeAllForUser(userId, currentSessionId),
    };
  }
}
```

<a id="p2-b4-me-routes"></a>

**`src/modules/me/me.routes.ts`** · [↑ Hướng dẫn](#p1-b4-4)

```ts
import { Router } from "express";
import { z } from "zod";
import { currentAuth, requireAuth } from "@/middleware/auth";
import {
  changePasswordSchema,
  deleteAccountSchema,
  updateProfileSchema,
} from "./me.schema";
import type { MeService } from "./me.service";

const idParam = z.object({ id: z.uuid() });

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
    await service.deleteAccount(
      currentAuth(req).userId,
      deleteAccountSchema.parse(req.body),
    );
    res.status(204).end();
  });

  r.put("/password", async (req, res) => {
    const { userId, sessionId } = currentAuth(req);
    await service.changePassword(
      userId,
      sessionId,
      changePasswordSchema.parse(req.body),
    );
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
    await service.revokeSession(
      currentAuth(req).userId,
      idParam.parse(req.params).id,
    );
    res.status(204).end();
  });

  return r;
}
```

<a id="p2-b4-test-profile"></a>

[↑ Hướng dẫn](#p1-b4-test)

<details><summary><code>tests/profile.test.ts</code></summary>

```ts
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "@/app";
import { migrate } from "@/db/migrate";
import { pool } from "@/db/pool";
import { registerUser, resetDb } from "./helpers";

const app = createApp();
beforeAll(() => migrate());
beforeEach(() => resetDb());
afterAll(() => pool.end());

const login = (email: string, password: string) =>
  request(app).post("/api/auth/login").send({ email, password });

describe("PATCH /api/me", () => {
  it("sửa tên + avatar", async () => {
    const u = await registerUser(app);
    const res = await request(app)
      .patch("/api/me")
      .set("Authorization", u.bearer)
      .send({ name: "Bình", avatarUrl: "https://cdn.example.com/a.png" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      name: "Bình",
      avatarUrl: "https://cdn.example.com/a.png",
    });
  });

  it("chỉ gửi 1 field thì field kia giữ nguyên; avatarUrl null = xoá", async () => {
    const u = await registerUser(app, { name: "An" });
    await request(app)
      .patch("/api/me")
      .set("Authorization", u.bearer)
      .send({ avatarUrl: "https://x.com/a.png" });
    const res = await request(app)
      .patch("/api/me")
      .set("Authorization", u.bearer)
      .send({ avatarUrl: null });
    expect(res.body).toMatchObject({ name: "An", avatarUrl: null });
  });

  it("body rỗng hoặc avatar javascript: -> 422", async () => {
    const u = await registerUser(app);
    for (const body of [{}, { avatarUrl: "javascript:alert(1)" }]) {
      const res = await request(app)
        .patch("/api/me")
        .set("Authorization", u.bearer)
        .send(body);
      expect(res.status).toBe(422);
    }
  });
});

describe("PUT /api/me/password", () => {
  it("đổi thành công: login bằng mật khẩu mới, thiết bị khác bị đăng xuất, thiết bị này giữ", async () => {
    const u = await registerUser(app);
    const other = await login(u.email, u.password);
    const res = await request(app)
      .put("/api/me/password")
      .set("Authorization", u.bearer)
      .send({ currentPassword: u.password, newPassword: "new-secret-456" });
    expect(res.status).toBe(204);
    expect((await login(u.email, u.password)).status).toBe(401);
    expect((await login(u.email, "new-secret-456")).status).toBe(200);
    const refreshOther = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: other.body.tokens.refreshToken });
    expect(refreshOther.status).toBe(401);
    const refreshMine = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: u.tokens.refreshToken });
    expect(refreshMine.status).toBe(200);
  });

  it("sai mật khẩu hiện tại -> 401 WRONG_PASSWORD", async () => {
    const u = await registerUser(app);
    const res = await request(app)
      .put("/api/me/password")
      .set("Authorization", u.bearer)
      .send({ currentPassword: "wrong-pass", newPassword: "new-secret-456" });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("WRONG_PASSWORD");
  });

  it("mật khẩu mới trùng cũ -> 422", async () => {
    const u = await registerUser(app);
    const res = await request(app)
      .put("/api/me/password")
      .set("Authorization", u.bearer)
      .send({ currentPassword: u.password, newPassword: u.password });
    expect(res.status).toBe(422);
  });
});

describe("DELETE /api/me", () => {
  it("đúng mật khẩu -> xoá user + mọi session", async () => {
    const u = await registerUser(app);
    const res = await request(app)
      .delete("/api/me")
      .set("Authorization", u.bearer)
      .send({ password: u.password });
    expect(res.status).toBe(204);
    const { rows } = await pool.query(
      "SELECT (SELECT count(*) FROM users)::int AS u, (SELECT count(*) FROM sessions)::int AS s",
    );
    expect(rows[0]).toEqual({ u: 0, s: 0 });
  });

  it("sai mật khẩu -> 401, không xoá", async () => {
    const u = await registerUser(app);
    const res = await request(app)
      .delete("/api/me")
      .set("Authorization", u.bearer)
      .send({ password: "wrong-pass" });
    expect(res.status).toBe(401);
    expect(
      (await request(app).get("/api/me").set("Authorization", u.bearer)).status,
    ).toBe(200);
  });
});
```

</details>

<a id="p2-b5"></a>

## Bước 5. Xác minh email + quên mật khẩu (SMTP)

Thứ tự viết: `.env.example` → `src/config/env.ts` → `src/errors.ts` → `migrations/002_user_tokens.sql` → `src/lib/mailer.ts` → `src/modules/auth/emails.ts` → `src/modules/auth/user-tokens.repo.ts` → `src/modules/users/users.repo.ts` → `src/modules/auth/auth.schema.ts` → `src/modules/auth/auth.service.ts` → `src/modules/auth/auth.routes.ts` → `src/app.ts`

<a id="p2-b5-env-example"></a>

**`.env.example`** · [↑ Hướng dẫn](#p1-b5-1)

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
# Dev: Mailpit trong docker-compose (xem thư ở http://localhost:8025)
SMTP_HOST=localhost
SMTP_PORT=1025
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
MAIL_FROM="Aihay <no-reply@aihay.local>"
```

<a id="p2-b5-env"></a>

**`src/config/env.ts`** · [↑ Hướng dẫn](#p1-b5-1)

```ts
import { z } from "zod";

// "true"/"false" trong env là chuỗi; z.coerce.boolean() biến "false" thành true -> phải tự đổi.
const bool = z.enum(["true", "false"]).transform((v) => v === "true");

const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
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
  SMTP_HOST: z.string().default("localhost"),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_SECURE: bool.default(false), // true khi dùng cổng 465
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().default("Aihay <no-reply@aihay.local>"),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error(
    "Invalid environment variables:",
    z.prettifyError(parsed.error),
  );
  process.exit(1);
}

export const env = parsed.data;
```

<a id="p2-b5-errors"></a>

**`src/errors.ts`** · [↑ Hướng dẫn](#p1-b5-errors)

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
```

<a id="p2-b5-002-user-tokens"></a>

**`migrations/002_user_tokens.sql`** · [↑ Hướng dẫn](#p1-b5-2)

```sql
-- Token 1 lần dùng gửi qua email: xác minh email, đặt lại mật khẩu.
CREATE TABLE user_tokens (
  id          BIGSERIAL PRIMARY KEY,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose     TEXT NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
  token_hash  TEXT NOT NULL UNIQUE,                -- chỉ lưu SHA-256, không lưu token gốc
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX user_tokens_user ON user_tokens (user_id, purpose);
```

<a id="p2-b5-mailer"></a>

**`src/lib/mailer.ts`** · [↑ Hướng dẫn](#p1-b5-3)

```ts
import nodemailer from "nodemailer";
import { env } from "@/config/env";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/** Service chỉ biết interface này. Prod dùng SMTP, test dùng bản giả lưu thư vào mảng. */
export interface Mailer {
  send(msg: MailMessage): Promise<void>;
}

export class SmtpMailer implements Mailer {
  // createTransport chưa mở kết nối; lần send() đầu tiên mới kết nối.
  private readonly transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER
      ? { user: env.SMTP_USER, pass: env.SMTP_PASS }
      : undefined,
    connectionTimeout: 10_000,
  });

  async send(msg: MailMessage): Promise<void> {
    await this.transport.sendMail({ from: env.MAIL_FROM, ...msg });
  }
}
```

<a id="p2-b5-emails"></a>

**`src/modules/auth/emails.ts`** · [↑ Hướng dẫn](#p1-b5-4)

```ts
import { env } from "@/config/env";
import type { MailMessage } from "@/lib/mailer";

const link = (path: string, token: string) =>
  `${env.APP_URL}${path}?token=${token}`;

export function verifyEmailMessage(
  to: string,
  name: string,
  token: string,
): MailMessage {
  const url = link("/verify-email", token);
  return {
    to,
    subject: "Xác minh email của bạn",
    text: `Chào ${name},\n\nBấm link sau để xác minh email (hết hạn sau 24 giờ):\n${url}\n\nNếu bạn không đăng ký, hãy bỏ qua email này.`,
  };
}

export function resetPasswordMessage(
  to: string,
  name: string,
  token: string,
): MailMessage {
  const url = link("/reset-password", token);
  return {
    to,
    subject: "Đặt lại mật khẩu",
    text: `Chào ${name},\n\nBấm link sau để đặt mật khẩu mới (hết hạn sau 30 phút):\n${url}\n\nNếu bạn không yêu cầu, hãy bỏ qua email này. Mật khẩu hiện tại vẫn giữ nguyên.`,
  };
}
```

<a id="p2-b5-user-tokens-repo"></a>

**`src/modules/auth/user-tokens.repo.ts`** · [↑ Hướng dẫn](#p1-b5-5)

```ts
import { type Db, pool } from "@/db/pool";

export type TokenPurpose = "verify_email" | "reset_password";

export const userTokensRepo = {
  async create(
    input: {
      userId: string;
      purpose: TokenPurpose;
      tokenHash: string;
      ttlMinutes: number;
    },
    db: Db = pool,
  ): Promise<void> {
    await db.query(
      `INSERT INTO user_tokens (user_id, purpose, token_hash, expires_at)
       VALUES ($1, $2, $3, now() + make_interval(mins => $4))`,
      [input.userId, input.purpose, input.tokenHash, input.ttlMinutes],
    );
  },

  /**
   * Đánh dấu đã dùng và trả user_id, trong 1 câu UPDATE.
   * 2 request dùng cùng token cùng lúc thì chỉ 1 cái nhận được user_id.
   */
  async consume(
    tokenHash: string,
    purpose: TokenPurpose,
    db: Db = pool,
  ): Promise<string | undefined> {
    const { rows } = await db.query<{ user_id: string }>(
      `UPDATE user_tokens SET used_at = now()
        WHERE token_hash = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > now()
       RETURNING user_id`,
      [tokenHash, purpose],
    );
    return rows[0]?.user_id;
  },

  /** Huỷ mọi token chưa dùng của user (vd: gửi link mới thì link cũ hết hiệu lực). */
  async invalidateAll(
    userId: string,
    purpose: TokenPurpose,
    db: Db = pool,
  ): Promise<void> {
    await db.query(
      "UPDATE user_tokens SET used_at = now() WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL",
      [userId, purpose],
    );
  },

  /** Lần tạo token gần nhất, để chặn bấm "gửi lại" liên tục. */
  async lastCreatedAt(
    userId: string,
    purpose: TokenPurpose,
  ): Promise<Date | undefined> {
    const { rows } = await pool.query<{ created_at: Date }>(
      `SELECT created_at FROM user_tokens WHERE user_id = $1 AND purpose = $2
        ORDER BY created_at DESC LIMIT 1`,
      [userId, purpose],
    );
    return rows[0]?.created_at;
  },
};
```

<a id="p2-b5-users-repo"></a>

**`src/modules/users/users.repo.ts`** · [↑ Hướng dẫn](#p1-b5-users-repo)

```ts
import { type Db, pool } from "@/db/pool";

export type Role = "user" | "admin";

export interface UserRow {
  id: string;
  email: string;
  email_verified_at: Date | null;
  password_hash: string;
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
    createdAt: u.created_at,
  };
}
export type PublicUser = ReturnType<typeof toPublicUser>;

export const usersRepo = {
  async findById(id: string, db: Db = pool): Promise<UserRow | undefined> {
    const { rows } = await db.query<UserRow>(
      "SELECT * FROM users WHERE id = $1",
      [id],
    );
    return rows[0];
  },

  async findByEmail(
    email: string,
    db: Db = pool,
  ): Promise<UserRow | undefined> {
    const { rows } = await db.query<UserRow>(
      "SELECT * FROM users WHERE email = $1",
      [email],
    );
    return rows[0];
  },

  async create(
    input: { email: string; passwordHash: string; name: string },
    db: Db = pool,
  ): Promise<UserRow> {
    const { rows } = await db.query<UserRow>(
      "INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3) RETURNING *",
      [input.email, input.passwordHash, input.name],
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
      [
        id,
        input.name ?? null,
        input.avatarUrl !== undefined,
        input.avatarUrl ?? null,
      ],
    );
    return rows[0];
  },

  async updatePassword(
    id: string,
    passwordHash: string,
    db: Db = pool,
  ): Promise<void> {
    await db.query(
      "UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1",
      [id, passwordHash],
    );
  },

  /** Gọi nhiều lần không sao: đã xác minh rồi thì giữ nguyên thời điểm cũ. */
  async markEmailVerified(id: string, db: Db = pool): Promise<void> {
    await db.query(
      "UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()), updated_at = now() WHERE id = $1",
      [id],
    );
  },

  /** Xoá hẳn. sessions (và các bảng con sau này) tự xoá theo nhờ ON DELETE CASCADE. */
  async delete(id: string): Promise<void> {
    await pool.query("DELETE FROM users WHERE id = $1", [id]);
  },
};
```

<a id="p2-b5-auth-schema"></a>

**`src/modules/auth/auth.schema.ts`** · [↑ Hướng dẫn](#p1-b5-6)

```ts
import { z } from "zod";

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

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
```

<a id="p2-b5-auth-service"></a>

**`src/modules/auth/auth.service.ts`** · [↑ Hướng dẫn](#p1-b5-7)

```ts
import { logger } from "@/config/logger";
import { withTransaction } from "@/db/pool";
import {
  BadRequestError,
  ConflictError,
  TooManyRequestsError,
  UnauthorizedError,
} from "@/errors";
import { randomToken, sha256 } from "@/lib/crypto";
import type { Mailer, MailMessage } from "@/lib/mailer";
import {
  DUMMY_PASSWORD_HASH,
  hashPassword,
  verifyPassword,
} from "@/lib/password";
import {
  toPublicUser,
  type UserRow,
  usersRepo,
} from "@/modules/users/users.repo";
import type {
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
} from "./auth.schema";
import { resetPasswordMessage, verifyEmailMessage } from "./emails";
import { type ClientInfo, startSession } from "./session.service";
import { sessionsRepo } from "./sessions.repo";
import { userTokensRepo } from "./user-tokens.repo";

const PG_UNIQUE_VIOLATION = "23505";
const VERIFY_TTL_MINUTES = 24 * 60;
const RESET_TTL_MINUTES = 30;
const RESEND_COOLDOWN_MS = 60_000;

export interface AuthDeps {
  mailer: Mailer;
}

export class AuthService {
  constructor(private readonly deps: AuthDeps) {}

  async register(input: RegisterInput, client: ClientInfo) {
    const passwordHash = await hashPassword(input.password);
    let user: UserRow;
    try {
      user = await usersRepo.create({
        email: input.email,
        passwordHash,
        name: input.name,
      });
    } catch (err) {
      // Dựa vào UNIQUE của DB (an toàn khi 2 request đăng ký cùng lúc), không check-rồi-insert.
      if ((err as { code?: string }).code === PG_UNIQUE_VIOLATION) {
        throw new ConflictError("Email already registered", "EMAIL_TAKEN");
      }
      throw err;
    }
    await this.sendVerification(user);
    return {
      user: toPublicUser(user),
      tokens: await startSession(user, client),
    };
  }

  async login(input: LoginInput, client: ClientInfo) {
    const user = await usersRepo.findByEmail(input.email);
    // Email không tồn tại vẫn băm 1 lần -> thời gian trả lời như sai mật khẩu.
    const ok = await verifyPassword(
      input.password,
      user?.password_hash ?? (await DUMMY_PASSWORD_HASH),
    );
    // Cùng 1 lỗi cho "sai email" và "sai mật khẩu": không cho biết email nào đã đăng ký.
    if (!user || !ok)
      throw new UnauthorizedError(
        "Invalid email or password",
        "INVALID_CREDENTIALS",
      );
    return {
      user: toPublicUser(user),
      tokens: await startSession(user, client),
    };
  }

  // ---------- Xác minh email ----------

  async verifyEmail(token: string) {
    const userId = await userTokensRepo.consume(sha256(token), "verify_email");
    if (!userId)
      throw new BadRequestError("Invalid or expired link", "INVALID_TOKEN");
    await usersRepo.markEmailVerified(userId);
  }

  async resendVerification(userId: string) {
    const user = await usersRepo.findById(userId);
    if (!user) throw new UnauthorizedError();
    if (user.email_verified_at) {
      throw new BadRequestError(
        "Email already verified",
        "EMAIL_ALREADY_VERIFIED",
      );
    }
    const last = await userTokensRepo.lastCreatedAt(userId, "verify_email");
    if (last && Date.now() - last.getTime() < RESEND_COOLDOWN_MS) {
      throw new TooManyRequestsError(
        "Please wait before requesting another email",
      );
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
      const userId = await userTokensRepo.consume(
        sha256(input.token),
        "reset_password",
        tx,
      );
      if (!userId)
        throw new BadRequestError("Invalid or expired link", "INVALID_TOKEN");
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

<a id="p2-b5-auth-routes"></a>

**`src/modules/auth/auth.routes.ts`** · [↑ Hướng dẫn](#p1-b5-8)

```ts
import { Router } from "express";
import { clientInfo, currentAuth, requireAuth } from "@/middleware/auth";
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

export function authRouter(service: AuthService) {
  const r = Router();

  r.post("/register", async (req, res) => {
    res
      .status(201)
      .json(
        await service.register(registerSchema.parse(req.body), clientInfo(req)),
      );
  });

  r.post("/login", async (req, res) => {
    res.json(await service.login(loginSchema.parse(req.body), clientInfo(req)));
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
  r.post("/email/verify", async (req, res) => {
    await service.verifyEmail(verifyEmailSchema.parse(req.body).token);
    res.status(204).end();
  });

  r.post("/email/resend", requireAuth, async (req, res) => {
    await service.resendVerification(currentAuth(req).userId);
    res.status(204).end();
  });

  r.post("/password/forgot", async (req, res) => {
    await service.forgotPassword(forgotPasswordSchema.parse(req.body).email);
    res.status(204).end();
  });

  r.post("/password/reset", async (req, res) => {
    await service.resetPassword(resetPasswordSchema.parse(req.body));
    res.status(204).end();
  });

  return r;
}
```

<a id="p2-b5-app"></a>

**`src/app.ts`** · [↑ Hướng dẫn](#p1-b5-8)

```ts
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env";
import { type Mailer, SmtpMailer } from "./lib/mailer";
import { errorHandler, notFoundHandler } from "./middleware/error-handler";
import { authRouter } from "./modules/auth/auth.routes";
import { AuthService } from "./modules/auth/auth.service";
import { healthRouter } from "./modules/health/health.routes";
import { meRouter } from "./modules/me/me.routes";
import { MeService } from "./modules/me/me.service";

/** Những thứ gọi ra bên ngoài. Test truyền bản giả. */
export interface AppDeps {
  mailer: Mailer;
}

export function createApp(overrides: Partial<AppDeps> = {}) {
  const deps: AppDeps = {
    mailer: overrides.mailer ?? new SmtpMailer(),
  };

  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN === "*" ? true : env.CORS_ORIGIN.split(","),
    }),
  );
  app.use(express.json({ limit: "10kb" }));

  app.use(healthRouter);
  app.use("/api/auth", authRouter(new AuthService(deps)));
  app.use("/api/me", meRouter(new MeService()));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
```

<a id="p2-b5-test-helpers"></a>

[↑ Hướng dẫn](#p1-b5-test)

<details><summary><code>tests/helpers.ts</code></summary>

```ts
import request from "supertest";
import { createApp } from "@/app";
import { pool } from "@/db/pool";
import type { Mailer, MailMessage } from "@/lib/mailer";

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

export function testApp() {
  const mailer = new FakeMailer();
  return { app: createApp({ mailer }), mailer };
}

/** Xoá sạch dữ liệu giữa các test. CASCADE xoá luôn bảng con. */
export async function resetDb() {
  await pool.query("TRUNCATE users CASCADE");
}

let seq = 0;
export async function registerUser(
  app: App,
  overrides: Record<string, string> = {},
) {
  seq += 1;
  const body = {
    email: `user${seq}@example.com`,
    password: "secret-123",
    name: "An",
    ...overrides,
  };
  const res = await request(app).post("/api/auth/register").send(body);
  if (res.status !== 201)
    throw new Error(`register failed: ${JSON.stringify(res.body)}`);
  return {
    ...body,
    user: res.body.user,
    tokens: res.body.tokens,
    bearer: `Bearer ${res.body.tokens.accessToken}`,
  };
}
```

</details>

<a id="p2-b5-test-email"></a>

[↑ Hướng dẫn](#p1-b5-test)

<details><summary><code>tests/email.test.ts</code></summary>

```ts
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { migrate } from "@/db/migrate";
import { pool } from "@/db/pool";
import { registerUser, resetDb, testApp } from "./helpers";

const { app, mailer } = testApp();
beforeAll(() => migrate());
beforeEach(async () => {
  await resetDb();
  mailer.sent.length = 0;
});
afterAll(() => pool.end());

const verify = (token: string) =>
  request(app).post("/api/auth/email/verify").send({ token });
const login = (email: string, password: string) =>
  request(app).post("/api/auth/login").send({ email, password });

describe("xác minh email", () => {
  it("đăng ký -> nhận thư có link -> verify -> emailVerified = true", async () => {
    const u = await registerUser(app);
    expect(mailer.sent[0]?.text).toContain(
      "http://localhost:5173/verify-email?token=",
    );
    expect((await verify(mailer.lastToken(u.email))).status).toBe(204);
    const me = await request(app).get("/api/me").set("Authorization", u.bearer);
    expect(me.body.emailVerified).toBe(true);
  });

  it("token chỉ dùng được 1 lần", async () => {
    const u = await registerUser(app);
    const token = mailer.lastToken(u.email);
    await verify(token);
    const again = await verify(token);
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe("INVALID_TOKEN");
  });

  it("DB chỉ lưu hash, không lưu token gốc", async () => {
    const u = await registerUser(app);
    const { rows } = await pool.query("SELECT token_hash FROM user_tokens");
    expect(rows[0].token_hash).not.toBe(mailer.lastToken(u.email));
    expect(rows[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("token hết hạn -> 400", async () => {
    const u = await registerUser(app);
    await pool.query(
      "UPDATE user_tokens SET expires_at = now() - interval '1 second'",
    );
    expect((await verify(mailer.lastToken(u.email))).status).toBe(400);
  });

  it("gửi lại: link cũ chết, link mới dùng được; bấm liền -> 429", async () => {
    const u = await registerUser(app);
    const oldToken = mailer.lastToken(u.email);
    await pool.query(
      "UPDATE user_tokens SET created_at = now() - interval '2 minutes'",
    );
    const resend = await request(app)
      .post("/api/auth/email/resend")
      .set("Authorization", u.bearer);
    expect(resend.status).toBe(204);
    const again = await request(app)
      .post("/api/auth/email/resend")
      .set("Authorization", u.bearer);
    expect(again.status).toBe(429);
    expect((await verify(oldToken)).status).toBe(400);
    expect((await verify(mailer.lastToken(u.email))).status).toBe(204);
  });

  it("đã xác minh rồi thì không gửi lại", async () => {
    const u = await registerUser(app);
    await verify(mailer.lastToken(u.email));
    const res = await request(app)
      .post("/api/auth/email/resend")
      .set("Authorization", u.bearer);
    expect(res.body.error.code).toBe("EMAIL_ALREADY_VERIFIED");
  });
});

describe("quên / đặt lại mật khẩu", () => {
  it("email không tồn tại vẫn 204, không gửi thư", async () => {
    const res = await request(app)
      .post("/api/auth/password/forgot")
      .send({ email: "nobody@example.com" });
    expect(res.status).toBe(204);
    expect(mailer.sent).toHaveLength(0);
  });

  it("đặt lại -> login mật khẩu mới được, mọi phiên cũ bị thu hồi, email coi như đã xác minh", async () => {
    const u = await registerUser(app);
    await request(app)
      .post("/api/auth/password/forgot")
      .send({ email: u.email.toUpperCase() });
    const token = mailer.lastToken(u.email);
    const res = await request(app)
      .post("/api/auth/password/reset")
      .send({ token, newPassword: "brand-new-789" });
    expect(res.status).toBe(204);
    expect((await login(u.email, u.password)).status).toBe(401);
    const ok = await login(u.email, "brand-new-789");
    expect(ok.status).toBe(200);
    expect(ok.body.user.emailVerified).toBe(true);
    const old = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: u.tokens.refreshToken });
    expect(old.status).toBe(401);
  });

  it("link đặt lại dùng 2 lần -> lần 2 lỗi; link cũ chết khi xin link mới", async () => {
    const u = await registerUser(app);
    await request(app)
      .post("/api/auth/password/forgot")
      .send({ email: u.email });
    const first = mailer.lastToken(u.email);
    await request(app)
      .post("/api/auth/password/forgot")
      .send({ email: u.email });
    const second = mailer.lastToken(u.email);
    const reset = (token: string) =>
      request(app)
        .post("/api/auth/password/reset")
        .send({ token, newPassword: "brand-new-789" });
    expect((await reset(first)).status).toBe(400);
    expect((await reset(second)).status).toBe(204);
    expect((await reset(second)).status).toBe(400);
  });

  it("gửi mail lỗi không làm API lỗi", async () => {
    mailer.send = async () => {
      throw new Error("SMTP down");
    };
    const res = await request(app)
      .post("/api/auth/register")
      .send({ email: "x@example.com", password: "secret-123", name: "X" });
    expect(res.status).toBe(201);
    mailer.send = async (m) => {
      mailer.sent.push(m);
    };
  });
});
```

</details>

Các file test cũ (`auth`, `sessions`, `profile`) chỉ đổi 2 dòng: bỏ `import { createApp } from "@/app"`, thay `const app = createApp();` bằng `const { app } = testApp();` (import `testApp` từ `./helpers`). Lý do: `createApp()` mặc định dùng `SmtpMailer` thật.

<a id="p2-b6"></a>

## Bước 6. Phân quyền + rate limit

Thứ tự viết: `.env.example` → `src/config/env.ts` → `src/middleware/auth.ts` → `src/middleware/rate-limit.ts` → `src/modules/users/users.repo.ts` → `src/modules/admin/admin.routes.ts` → `src/modules/auth/auth.routes.ts` → `src/app.ts`

<a id="p2-b6-env-example"></a>

**`.env.example`** · [↑ Hướng dẫn](#p1-b6-1)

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
```

<a id="p2-b6-env"></a>

**`src/config/env.ts`** · [↑ Hướng dẫn](#p1-b6-1)

```ts
import { z } from "zod";

// "true"/"false" trong env là chuỗi; z.coerce.boolean() biến "false" thành true -> phải tự đổi.
const bool = z.enum(["true", "false"]).transform((v) => v === "true");

const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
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
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error(
    "Invalid environment variables:",
    z.prettifyError(parsed.error),
  );
  process.exit(1);
}

export const env = parsed.data;
```

<a id="p2-b6-auth"></a>

**`src/middleware/auth.ts`** · [↑ Hướng dẫn](#p1-b6-2)

```ts
import type { Request, RequestHandler } from "express";
import { ForbiddenError, UnauthorizedError } from "@/errors";
import type { ClientInfo } from "@/modules/auth/session.service";
import { type AccessClaims, verifyAccessToken } from "@/modules/auth/tokens";
import type { Role } from "@/modules/users/users.repo";

/** Đọc `Authorization: Bearer <accessToken>`, hợp lệ thì gắn `req.auth`. */
export const requireAuth: RequestHandler = (req, _res, next) => {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
  if (!token) return next(new UnauthorizedError("Missing bearer token"));
  const claims = verifyAccessToken(token);
  if (!claims)
    return next(
      new UnauthorizedError("Invalid or expired token", "INVALID_TOKEN"),
    );
  req.auth = claims;
  next();
};

/** Đặt sau `requireAuth`. Role lấy từ access token (role đổi thì có hiệu lực sau lần refresh tới). */
export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) return next(new UnauthorizedError());
    if (!roles.includes(req.auth.role))
      return next(new ForbiddenError("Insufficient role"));
    next();
  };
}

/** Dùng trong handler đã qua `requireAuth`, tránh phải viết `req.auth!`. */
export function currentAuth(req: Request): AccessClaims {
  if (!req.auth) throw new UnauthorizedError();
  return req.auth;
}

export function clientInfo(req: Request): ClientInfo {
  return { userAgent: req.get("user-agent"), ip: req.ip };
}
```

<a id="p2-b6-rate-limit"></a>

**`src/middleware/rate-limit.ts`** · [↑ Hướng dẫn](#p1-b6-3)

```ts
import rateLimit from "express-rate-limit";
import { TooManyRequestsError } from "@/errors";

/**
 * Giới hạn số request / IP trong 15 phút. Dùng cho các route bị dò mật khẩu, spam email.
 * Store trong RAM: chạy nhiều instance thì mỗi instance đếm riêng (xem "Mở rộng sau").
 */
export function authRateLimit(max: number) {
  return rateLimit({
    windowMs: 15 * 60_000,
    limit: max,
    standardHeaders: "draft-8", // trả header RateLimit-* cho client biết còn bao nhiêu lượt
    legacyHeaders: false,
    // Mặc định trả text; chuyển sang errorHandler để mọi lỗi cùng 1 dạng JSON.
    handler: (_req, _res, next) =>
      next(new TooManyRequestsError("Too many attempts, try again later")),
  });
}
```

<a id="p2-b6-users-repo"></a>

**`src/modules/users/users.repo.ts`** · [↑ Hướng dẫn](#p1-b6-5)

```ts
import { type Db, pool } from "@/db/pool";

export type Role = "user" | "admin";

export interface UserRow {
  id: string;
  email: string;
  email_verified_at: Date | null;
  password_hash: string;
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
    createdAt: u.created_at,
  };
}
export type PublicUser = ReturnType<typeof toPublicUser>;

export const usersRepo = {
  async findById(id: string, db: Db = pool): Promise<UserRow | undefined> {
    const { rows } = await db.query<UserRow>(
      "SELECT * FROM users WHERE id = $1",
      [id],
    );
    return rows[0];
  },

  async findByEmail(
    email: string,
    db: Db = pool,
  ): Promise<UserRow | undefined> {
    const { rows } = await db.query<UserRow>(
      "SELECT * FROM users WHERE email = $1",
      [email],
    );
    return rows[0];
  },

  async create(
    input: { email: string; passwordHash: string; name: string },
    db: Db = pool,
  ): Promise<UserRow> {
    const { rows } = await db.query<UserRow>(
      "INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3) RETURNING *",
      [input.email, input.passwordHash, input.name],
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
      [
        id,
        input.name ?? null,
        input.avatarUrl !== undefined,
        input.avatarUrl ?? null,
      ],
    );
    return rows[0];
  },

  async updatePassword(
    id: string,
    passwordHash: string,
    db: Db = pool,
  ): Promise<void> {
    await db.query(
      "UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1",
      [id, passwordHash],
    );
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
      pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM users WHERE ${where}`,
        [input.q ?? null],
      ),
    ]);
    return { items: items.rows, total: total.rows[0]?.n ?? 0 };
  },

  /** Xoá hẳn. sessions (và các bảng con sau này) tự xoá theo nhờ ON DELETE CASCADE. */
  async delete(id: string): Promise<void> {
    await pool.query("DELETE FROM users WHERE id = $1", [id]);
  },
};
```

<a id="p2-b6-admin-routes"></a>

**`src/modules/admin/admin.routes.ts`** · [↑ Hướng dẫn](#p1-b6-6)

```ts
import { Router } from "express";
import { z } from "zod";
import { BadRequestError, NotFoundError } from "@/errors";
import { currentAuth, requireAuth, requireRole } from "@/middleware/auth";
import { toPublicUser, usersRepo } from "@/modules/users/users.repo";

const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  q: z.string().trim().min(1).max(100).optional(),
});
const idParam = z.object({ id: z.uuid() });
const roleBody = z.object({ role: z.enum(["user", "admin"]) });

export function adminRouter() {
  const r = Router();
  r.use(requireAuth, requireRole("admin"));

  r.get("/users", async (req, res) => {
    const { items, total } = await usersRepo.list(listQuery.parse(req.query));
    res.json({ items: items.map(toPublicUser), total });
  });

  r.patch("/users/:id/role", async (req, res) => {
    const { id } = idParam.parse(req.params);
    const { role } = roleBody.parse(req.body);
    // Chặn admin tự hạ quyền mình -> tránh hệ thống không còn admin nào.
    if (id === currentAuth(req).userId) {
      throw new BadRequestError(
        "Cannot change your own role",
        "CANNOT_CHANGE_OWN_ROLE",
      );
    }
    const user = await usersRepo.setRole(id, role);
    if (!user) throw new NotFoundError("User not found", "USER_NOT_FOUND");
    res.json(toPublicUser(user));
  });

  return r;
}
```

<a id="p2-b6-auth-routes"></a>

**`src/modules/auth/auth.routes.ts`** · [↑ Hướng dẫn](#p1-b6-4)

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

export function authRouter(
  service: AuthService,
  opts: { rateLimitMax: number },
) {
  const r = Router();
  // Tạo trong hàm (không phải biến module): mỗi app có bộ đếm riêng, test không ảnh hưởng nhau.
  const limit = authRateLimit(opts.rateLimitMax);

  r.post("/register", limit, async (req, res) => {
    res
      .status(201)
      .json(
        await service.register(registerSchema.parse(req.body), clientInfo(req)),
      );
  });

  r.post("/login", limit, async (req, res) => {
    res.json(await service.login(loginSchema.parse(req.body), clientInfo(req)));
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

<a id="p2-b6-app"></a>

**`src/app.ts`** · [↑ Hướng dẫn](#p1-b6-7)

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
import { healthRouter } from "./modules/health/health.routes";
import { meRouter } from "./modules/me/me.routes";
import { MeService } from "./modules/me/me.service";

/** Những thứ gọi ra bên ngoài hoặc cần chỉnh khi test. */
export interface AppDeps {
  mailer: Mailer;
  authRateLimitMax: number;
}

export function createApp(overrides: Partial<AppDeps> = {}) {
  const deps: AppDeps = {
    mailer: overrides.mailer ?? new SmtpMailer(),
    authRateLimitMax: overrides.authRateLimitMax ?? env.AUTH_RATE_LIMIT_MAX,
  };

  const app = express();
  app.disable("x-powered-by");
  // Đứng sau Caddy: req.ip phải lấy từ X-Forwarded-For, không thì mọi request cùng 1 IP.
  app.set("trust proxy", env.TRUST_PROXY);
  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN === "*" ? true : env.CORS_ORIGIN.split(","),
    }),
  );
  app.use(express.json({ limit: "10kb" }));

  app.use(healthRouter);
  app.use(
    "/api/auth",
    authRouter(new AuthService(deps), { rateLimitMax: deps.authRateLimitMax }),
  );
  app.use("/api/me", meRouter(new MeService()));
  app.use("/api/admin", adminRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
```

<a id="p2-b6-test-helpers"></a>

[↑ Hướng dẫn](#p1-b6-test)

<details><summary><code>tests/helpers.ts</code></summary>

```ts
import request from "supertest";
import { type AppDeps, createApp } from "@/app";
import { pool } from "@/db/pool";
import type { Mailer, MailMessage } from "@/lib/mailer";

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

export function testApp(overrides: Partial<AppDeps> = {}) {
  const mailer = new FakeMailer();
  return { app: createApp({ mailer, ...overrides }), mailer };
}

/** Xoá sạch dữ liệu giữa các test. CASCADE xoá luôn bảng con. */
export async function resetDb() {
  await pool.query("TRUNCATE users CASCADE");
}

let seq = 0;
export async function registerUser(
  app: App,
  overrides: Record<string, string> = {},
) {
  seq += 1;
  const body = {
    email: `user${seq}@example.com`,
    password: "secret-123",
    name: "An",
    ...overrides,
  };
  const res = await request(app).post("/api/auth/register").send(body);
  if (res.status !== 201)
    throw new Error(`register failed: ${JSON.stringify(res.body)}`);
  return {
    ...body,
    user: res.body.user,
    tokens: res.body.tokens,
    bearer: `Bearer ${res.body.tokens.accessToken}`,
  };
}

/** Cấp quyền admin trực tiếp trong DB rồi refresh để access token mang role mới. */
export async function makeAdmin(
  app: App,
  u: Awaited<ReturnType<typeof registerUser>>,
) {
  await pool.query("UPDATE users SET role = 'admin' WHERE id = $1", [
    u.user.id,
  ]);
  const res = await request(app)
    .post("/api/auth/refresh")
    .send({ refreshToken: u.tokens.refreshToken });
  return `Bearer ${res.body.tokens.accessToken}`;
}
```

</details>

<a id="p2-b6-test-admin"></a>

[↑ Hướng dẫn](#p1-b6-test)

<details><summary><code>tests/admin.test.ts</code></summary>

```ts
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { migrate } from "@/db/migrate";
import { pool } from "@/db/pool";
import { makeAdmin, registerUser, resetDb, testApp } from "./helpers";

const { app } = testApp();
beforeAll(() => migrate());
beforeEach(() => resetDb());
afterAll(() => pool.end());

describe("phân quyền", () => {
  it("user thường gọi /api/admin -> 403", async () => {
    const u = await registerUser(app);
    const res = await request(app)
      .get("/api/admin/users")
      .set("Authorization", u.bearer);
    expect(res.status).toBe(403);
  });

  it("admin xem danh sách, tìm theo email", async () => {
    const admin = await registerUser(app, { email: "boss@example.com" });
    await registerUser(app, { email: "an@example.com" });
    await registerUser(app, { email: "binh@example.com" });
    const bearer = await makeAdmin(app, admin);
    const all = await request(app)
      .get("/api/admin/users")
      .set("Authorization", bearer);
    expect(all.body.total).toBe(3);
    const found = await request(app)
      .get("/api/admin/users?q=BINH&limit=10")
      .set("Authorization", bearer);
    expect(found.body.items.map((u: { email: string }) => u.email)).toEqual([
      "binh@example.com",
    ]);
  });

  it("admin cấp quyền cho người khác; không tự đổi quyền mình", async () => {
    const admin = await registerUser(app);
    const u = await registerUser(app);
    const bearer = await makeAdmin(app, admin);
    const ok = await request(app)
      .patch(`/api/admin/users/${u.user.id}/role`)
      .set("Authorization", bearer)
      .send({ role: "admin" });
    expect(ok.body.role).toBe("admin");
    const self = await request(app)
      .patch(`/api/admin/users/${admin.user.id}/role`)
      .set("Authorization", bearer)
      .send({ role: "user" });
    expect(self.body.error.code).toBe("CANNOT_CHANGE_OWN_ROLE");
  });
});

describe("rate limit", () => {
  it("quá số lần login -> 429 JSON, có header RateLimit", async () => {
    const { app: limited } = testApp({ authRateLimitMax: 3 });
    const body = { email: "x@example.com", password: "wrong-pass" };
    for (let i = 0; i < 3; i++) {
      expect(
        (await request(limited).post("/api/auth/login").send(body)).status,
      ).toBe(401);
    }
    const res = await request(limited).post("/api/auth/login").send(body);
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe("TOO_MANY_REQUESTS");
    expect(res.headers.ratelimit).toBeDefined();
  });

  it("refresh không bị tính vào giới hạn", async () => {
    const { app: limited } = testApp({ authRateLimitMax: 1 });
    const u = await registerUser(limited);
    let token = u.tokens.refreshToken;
    for (let i = 0; i < 3; i++) {
      const res = await request(limited)
        .post("/api/auth/refresh")
        .send({ refreshToken: token });
      expect(res.status).toBe(200);
      token = res.body.tokens.refreshToken;
    }
  });
});
```

</details>

[← README](README.md) · [Phase 2: Google →](02-GOOGLE.md)
