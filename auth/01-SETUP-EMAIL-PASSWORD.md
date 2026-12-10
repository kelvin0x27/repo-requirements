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
| `.vscode/settings.json`                | VS Code tự format theo Biome khi lưu                           |
| `.vscode/extensions.json`              | Gợi ý cài extension Biome cho cả team                          |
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

**`.vscode/settings.json`** (VS Code format bằng Biome mỗi khi lưu file)

```json
{
  "editor.defaultFormatter": "biomejs.biome",
  "editor.formatOnSave": true,
  "editor.codeActionsOnSave": {
    "source.fixAll.biome": "explicit",
    "source.organizeImports.biome": "explicit"
  },
  "[typescript]": { "editor.defaultFormatter": "biomejs.biome" },
  "[json]": { "editor.defaultFormatter": "biomejs.biome" },
  "[jsonc]": { "editor.defaultFormatter": "biomejs.biome" }
}
```

**`.vscode/extensions.json`**

```json
{
  "recommendations": ["biomejs.biome"]
}
```

- Cài extension **Biome** (`biomejs.biome`). VS Code sẽ tự dùng bản `@biomejs/biome` trong `node_modules` (cài ở 0.3), nên cấu hình `biome.json` ở trên là nguồn duy nhất cho cả editor lẫn `pnpm check`.
- `formatOnSave` format file; `source.fixAll.biome` sửa lỗi lint tự sửa được; `source.organizeImports.biome` sắp xếp import. Ba thứ này khớp với `pnpm check:fix`.
- Không dùng Prettier / ESLint cho project này. Nếu máy bạn có sẵn extension Prettier thì `defaultFormatter` ở trên đã ép dùng Biome.
- Sau khi tạo file, chạy **Developer: Reload Window** nếu lưu file chưa thấy format.
- `.vscode/` **không** nằm trong `.gitignore` (ở dưới), commit luôn để cả team dùng chung.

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

`pnpm check` phải in `Checked ... files`, không lỗi. Mở 1 file `.ts`, sửa thụt lề lung tung rồi lưu: Biome phải tự format lại. Không tự format thì kiểm tra extension `biomejs.biome` đã bật chưa (`Ctrl+Shift+P` → `Biome: Show Output`). `pnpm test` lúc này báo `No test files found`: vẫn đúng, vì chưa có test nào.

---

# PHẦN 1. HƯỚNG DẪN TỰ LÀM

Phần này **không có code đáp án**, chỉ mô tả. Mỗi file mở đầu bằng **File này để làm gì**. Mỗi hàm ghi `tên(tham số) → kiểu trả về`, rồi **Để làm gì** (dùng ở route / thao tác nào của user) và **Làm thế nào** (từng bước, gọi hàm nào). Bí quá thì mở Phần 2 cùng bước.

**Quy ước code:**

- Mọi hàm viết dạng _arrow function_ (ES6): hàm thường `const f = () => {}`, hàm trong object `f: () => {}`, method trong class `f = () => {}`. Chỉ `constructor` viết dạng method.
- Chuỗi dùng ở nhiều chỗ (mã lỗi, role, loại token...) khai báo 1 lần bằng `enum` rồi dùng `ErrorCode.EMAIL_TAKEN`, `Role.ADMIN`... thay vì gõ lại chuỗi. Gõ sai tên enum thì TypeScript báo lỗi ngay; gõ sai chuỗi thì không ai biết.

<a id="p1-b1"></a>

## Bước 1. Khung server + DB

**Mục tiêu:** có 1 server Express chạy được, nối được Postgres, chưa có tính năng đăng nhập nào. Xong bước này:

- `curl localhost:3000/health` → `200 {"status":"ok","uptime":12.3}`.
- Gọi route không tồn tại, ví dụ `GET /abc` → `404 {"error":{"code":"NOT_FOUND","message":"Route GET /abc not found"}}`.
- Gửi body JSON hỏng (ví dụ `{oops`) → `400 {"error":{"code":"INVALID_JSON",...}}`.
- Mỗi lần server khởi động, nó tự tạo / sửa bảng trong DB theo các file `.sql` trong `migrations/`.

Mọi bước sau (đăng ký, đăng nhập...) chỉ **thêm route** vào khung này.

**Cấu trúc thư mục sau bước này:**

```
auth-server/
├── .env.example, .env
├── migrations/                  (còn trống, bước 2 mới có file .sql)
├── src/
│   ├── config/
│   │   ├── env.ts               đọc + kiểm tra biến môi trường
│   │   └── logger.ts            in log
│   ├── db/
│   │   ├── pool.ts              kết nối Postgres + withTransaction
│   │   └── migrate.ts           chạy các file .sql trong migrations/
│   ├── middleware/
│   │   └── error-handler.ts     404 + gom mọi lỗi về 1 dạng JSON
│   ├── modules/health/
│   │   └── health.routes.ts     GET /health
│   ├── errors.ts                AppError, NotFoundError
│   ├── app.ts                   tạo Express app (chưa mở cổng)
│   └── server.ts                điểm chạy: migrate → mở cổng → tắt êm
└── tests/
    └── app.test.ts
```

**Một request đi qua những gì:**

_Middleware_ là 1 hàm `(req, res, next)` chạy trước handler của route. Nó làm 1 việc (thêm header, đọc body...) rồi gọi `next()` để chuyển request cho hàm kế tiếp. Express chạy middleware **theo thứ tự `app.use`**.

```
request → helmet → cors → express.json ──(JSON hỏng)──────────────────────────→ errorHandler → 400 INVALID_JSON
                                │
                                └→ healthRouter ──(khớp /health)──→ 200 JSON
                                        └─(không khớp)→ notFoundHandler → NotFoundError → errorHandler → 404 JSON
```

**Lúc chạy `pnpm dev`:** `src/server.ts` chạy → import `env.ts` (env sai thì thoát ngay) → `migrate()` → `listen(PORT)` → chờ Ctrl+C / Docker dừng để tắt êm.

Viết theo đúng thứ tự các mục dưới đây: **file bị import viết trước**, nên viết xong file nào chạy `pnpm typecheck` file đó được. Mỗi mục có link **→ Code mẫu** nhảy tới code đáp án ở Phần 2; bên Phần 2 có link **↑ Hướng dẫn** để quay lại.

> Nếu đã làm guide giá vàng: bước này gần như bước 1 + bước 7 bên đó. Chỉ khác `DATABASE_URL` có ngay từ đầu, logger có `redact`, app có `express.json`, error handler có nhánh `INVALID_JSON`, và `pool.ts` có thêm `Db` + `withTransaction`.

<a id="p1-b1-env-example"></a>

### 1.1. `.env.example` → copy ra `.env`

[→ Code mẫu](#p2-b1-env-example)

**File này để làm gì:** _biến môi trường_ (env) là các cấu hình thay đổi theo máy: cổng server, địa chỉ DB, mật khẩu... Không viết cứng trong code, mà để trong file `.env`, mỗi dòng `TÊN=giá trị`.

- `.env.example`: file mẫu, **commit lên git**, để người khác biết cần những biến nào.
- `.env`: bản thật trên máy bạn, **không commit** (đã có trong `.gitignore`), vì sau này sẽ chứa mật khẩu, secret.

**Bước này cần 5 biến:**

| Biến           | Giá trị dev                              | Ý nghĩa                                                                      |
| -------------- | ---------------------------------------- | ---------------------------------------------------------------------------- |
| `NODE_ENV`     | `development`                            | Đang chạy ở môi trường nào. `development` thì log có màu                     |
| `PORT`         | `3000`                                   | Cổng server nghe                                                             |
| `LOG_LEVEL`    | `debug`                                  | Mức log thấp nhất được in                                                    |
| `CORS_ORIGIN`  | `*`                                      | Domain được gọi API từ trình duyệt. Nhiều domain thì cách nhau bằng dấu phẩy |
| `DATABASE_URL` | `postgres://app:app@localhost:5435/auth` | Địa chỉ DB. Khớp user/mật khẩu/cổng trong `docker-compose.yml` (0.2)         |

**Làm thế nào:** tạo `.env.example` gồm 5 dòng trên (ví dụ dòng đầu `NODE_ENV=development`), rồi chạy `cp .env.example .env`.

**Vì sao `pnpm dev` đọc được `.env`:** script `dev` trong `package.json` có cờ `--env-file-if-exists=.env`, Node tự nạp file này vào `process.env` (không cần thư viện `dotenv`). Test **không** đọc `.env`; env của test nằm trong `vitest.config.mts`.

<a id="p1-b1-env"></a>

### 1.2. `src/config/env.ts`: `export const env`

[→ Code mẫu](#p2-b1-env)

**File này để làm gì:** Node đưa env vào `process.env`, nhưng mọi giá trị đều là **chuỗi** (hoặc `undefined` nếu thiếu): `process.env.PORT` là `"3000"`, không phải `3000`. File này đọc `process.env` **1 lần lúc khởi động**, kiểm tra đủ và đúng kiểu, rồi export object `env` đã đúng kiểu. Mọi file khác `import { env } from "@/config/env"` và dùng `env.PORT` (kiểu `number`), không ai đọc thẳng `process.env` nữa.

Ví dụ:

- `.env` đúng → `env` = `{ NODE_ENV: "development", PORT: 3000, LOG_LEVEL: "debug", CORS_ORIGIN: "*", DATABASE_URL: "postgres://..." }`.
- `.env` ghi `PORT=abc` hoặc thiếu `DATABASE_URL` → in lỗi rõ ràng rồi thoát luôn, server không chạy.

**Zod là gì:** thư viện kiểm tra dữ liệu. Bạn mô tả "dữ liệu phải trông như thế này" bằng 1 _schema_ (ví dụ `z.object({ PORT: z.number() })`), rồi đưa dữ liệu vào để zod kiểm tra. Sai thì zod báo lỗi chỉ rõ field nào sai. File này dùng zod cho env; các bước sau dùng zod để kiểm tra body request.

**`export const env`**

- **Để làm gì:** object cấu hình dùng chung cho cả app.
- **Làm thế nào:**
  1. Khai báo `const schema = z.object({ ... })` với 5 field:
     - `NODE_ENV: z.enum(["development", "test", "production"]).default("development")`: chỉ nhận 1 trong 3 chuỗi, thiếu thì lấy `development`.
     - `PORT: z.coerce.number().int().positive().default(3000)`: `coerce` đổi chuỗi `"3000"` thành số `3000` rồi mới kiểm tra là số nguyên dương.
     - `LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info")`.
     - `CORS_ORIGIN: z.string().default("*")`.
     - `DATABASE_URL: z.string().min(1)`: **không có `.default`**, thiếu là lỗi.
  2. `const parsed = schema.safeParse(process.env)`. `safeParse` không ném lỗi, mà trả `{ success: true, data }` hoặc `{ success: false, error }`.
  3. `if (!parsed.success)`: `console.error("Invalid environment variables:", z.prettifyError(parsed.error))` rồi `process.exit(1)`. Dùng `console` chứ không dùng `logger`, vì `logger` (1.3) lại import `env`.
  4. `export const env = parsed.data`.
- **Vì sao kiểm tra ngay lúc khởi động:** config sai thì server chết ngay, thấy lỗi ngay (_fail fast_). Không kiểm tra thì server vẫn chạy, tới lúc có request dùng tới biến sai mới lỗi, khó tìm nguyên nhân hơn.

<a id="p1-b1-logger"></a>

### 1.3. `src/config/logger.ts`: `export const logger`

[→ Code mẫu](#p2-b1-logger)

**File này để làm gì:** in log (server khởi động, lỗi xảy ra, migration đã chạy...) thay cho `console.log`. Dùng thư viện `pino`: log có mức độ (`info`, `error`...), lọc được theo `LOG_LEVEL`, và tự che mật khẩu / token. Ví dụ `logger.info({ file }, "Migration applied")` in ra 1 dòng log có kèm field `file`.

**`export const logger`**

- **Để làm gì:** 1 logger dùng chung cho cả app. Mọi file `import { logger } from "@/config/logger"`.
- **Làm thế nào:** `export const logger = pino({ level, redact, ...transport })`:
  - `level: env.LOG_LEVEL`: log có mức thấp hơn thì không in. Ví dụ `LOG_LEVEL=info` thì `logger.debug(...)` không in.
  - `redact: ["req.headers.authorization", "*.password", "*.refreshToken", "*.token", "*.code"]`: trước khi in, pino thay giá trị các field này bằng `[Redacted]`. `*.password` nghĩa là field `password` nằm trong bất kỳ object nào.
  - Chỉ khi `env.NODE_ENV === "development"` mới thêm `transport: { target: "pino-pretty", options: { colorize: true } }` để log có màu, dễ đọc. Viết bằng spread: `...(env.NODE_ENV === "development" ? { transport: {...} } : {})`. Production in JSON thuần, máy đọc dễ hơn và nhanh hơn.
- **Vì sao cần `redact`:** server auth nhận mật khẩu, token, mã OTP. Lỡ viết `logger.info({ body: req.body })` một lần là mật khẩu của user nằm trong file log. `redact` chặn từ gốc.
- Test đặt `LOG_LEVEL=silent` (đã có trong `vitest.config.mts`) nên chạy test không in log.

<a id="p1-b1-errors"></a>

### 1.4. `src/errors.ts`: `ErrorCode`, `AppError`, `NotFoundError`

[→ Code mẫu](#p2-b1-errors)

**File này để làm gì:** định nghĩa các lớp lỗi "biết trước" của app, mỗi lỗi mang sẵn HTTP status và mã lỗi. Code xử lý nghiệp vụ chỉ cần `throw` lỗi, không tự viết `res.status(...).json(...)`. `errorHandler` (1.5) bắt lỗi và trả JSON cho client. Ví dụ bước 2, đăng ký bằng email đã có:

```
throw new ConflictError("Email already registered", ErrorCode.EMAIL_TAKEN)
   → client nhận: 409 { "error": { "code": "EMAIL_TAKEN", "message": "Email already registered" } }
```

**`export enum ErrorCode`**

- **Để làm gì:** 1 chỗ duy nhất liệt kê mọi mã lỗi API trả về. Code ném lỗi viết `ErrorCode.NOT_FOUND`, test so sánh `ErrorCode.NOT_FOUND`, client `switch` theo đúng các chuỗi này. Gõ sai `ErrorCode.NOT_FUOND` thì TypeScript báo lỗi ngay; gõ sai chuỗi `"NOT_FUOND"` thì chạy tới lúc lỗi mới biết.
- **Làm thế nào:** đặt **đầu file** (enum không được dùng trước khi khai báo):

  ```ts
  export enum ErrorCode {
    APP_ERROR = "APP_ERROR",
    VALIDATION_ERROR = "VALIDATION_ERROR",
    INVALID_JSON = "INVALID_JSON",
    INTERNAL_ERROR = "INTERNAL_ERROR",
    NOT_FOUND = "NOT_FOUND",
  }
  ```

  Mỗi phần tử có tên = giá trị (chuỗi), để JSON trả cho client vẫn là `"NOT_FOUND"`. Bước sau cần mã mới thì thêm phần tử vào enum này.

**`export class AppError extends Error`**

- **Để làm gì:** lớp cha của mọi lỗi biết trước. `errorHandler` thấy lỗi là `AppError` thì đọc `statusCode`, `code`, `details` để trả về.
- **Làm thế nào:**
  1. Constructor nhận 4 tham số, viết dạng _parameter properties_ (thêm `public readonly` trước tham số là TypeScript tự tạo field cùng tên): `public readonly statusCode: number`, `message: string`, `public readonly code: ErrorCode = ErrorCode.APP_ERROR`, `public readonly details?: unknown`.
  2. Trong thân: `super(message)` (gán `message` cho lớp `Error`), rồi `this.name = new.target.name`. `new.target` là lớp đang được `new`, nên lỗi `NotFoundError` có `name` là `"NotFoundError"` chứ không phải `"Error"`; log dễ đọc hơn.

**`export class NotFoundError extends AppError`**

- **Để làm gì:** lỗi 404, dùng khi không tìm thấy route (1.5) hoặc không thấy dữ liệu (ví dụ user đã bị xoá).
- **Làm thế nào:** constructor nhận `message = "Not found"`, `code: ErrorCode = ErrorCode.NOT_FOUND`, gọi `super(404, message, code)`.

> Bước 2 thêm các lớp lỗi khác (`UnauthorizedError`, `ConflictError`...) vào file này theo cùng kiểu.

<a id="p1-b1-error-handler"></a>

### 1.5. `src/middleware/error-handler.ts`: `notFoundHandler`, `errorHandler`

[→ Code mẫu](#p2-b1-error-handler)

**File này để làm gì:** đảm bảo **mọi** lỗi đều trả về cho client cùng 1 dạng JSON `{ error: { code, message, details? } }`, dù lỗi đến từ đâu: route không tồn tại, body sai, lỗi nghiệp vụ, hay bug. Client chỉ cần đọc `error.code` để biết chuyện gì xảy ra.

```
không route nào khớp → notFoundHandler → next(NotFoundError) ─┐
route ném lỗi (throw) ─────────────────────────────────────────┼→ errorHandler → res.status(...).json({ error })
express.json gặp body hỏng ────────────────────────────────────┘
```

Express 5 tự bắt lỗi ném ra trong handler `async` và chuyển cho `errorHandler`, nên route chỉ cần `throw`, không cần `try/catch`.

**`export const notFoundHandler: RequestHandler`**

- **Để làm gì:** gắn **sau mọi route**. Request rơi xuống tới đây nghĩa là không route nào khớp, ví dụ `GET /abc`.
- **Làm thế nào:** `(req, _res, next) => next(new NotFoundError(\`Route ${req.method} ${req.path} not found\`))`. Không tự trả response mà chuyển lỗi cho `errorHandler`, để 404 cũng cùng dạng JSON với mọi lỗi khác.

**`export const errorHandler: ErrorRequestHandler`**

- **Để làm gì:** chỗ duy nhất biến lỗi thành response.
- **Làm thế nào:**
  1. Khai báo **đủ 4 tham số** `(err, _req, res, _next)`. Express nhận ra "đây là error handler" nhờ hàm có 4 tham số; thiếu 1 cái là nó coi như middleware thường và không bao giờ gọi khi có lỗi. Tham số không dùng thì đặt tên bắt đầu bằng `_` cho Biome khỏi cảnh báo.
  2. Kiểm tra lần lượt theo bảng dưới, gặp loại nào thì `res.status(...).json({ error: {...} })` rồi `return`. Cột `code` dùng enum `ErrorCode` (1.4, nhớ `import { AppError, ErrorCode, NotFoundError } from "@/errors"`); JSON gửi đi vẫn là chuỗi `"VALIDATION_ERROR"`...:

| Loại lỗi                             | Nhận biết                             | Status           | `code`             | `message`                 | `details`                                                                               |
| ------------------------------------ | ------------------------------------- | ---------------- | ------------------ | ------------------------- | --------------------------------------------------------------------------------------- |
| Zod (body sai, ví dụ email sai dạng) | `err instanceof ZodError`             | 422              | `ErrorCode.VALIDATION_ERROR` | `"Validation failed"`     | `err.issues.map((i) => ({ path: i.path.join("."), message: i.message }))`               |
| Lỗi nghiệp vụ (`AppError` và lớp con) | `err instanceof AppError`             | `err.statusCode` | `err.code`         | `err.message`             | `err.details`                                                                           |
| Body JSON hỏng                       | `err?.type === "entity.parse.failed"` | 400              | `ErrorCode.INVALID_JSON`     | `"Malformed JSON body"`   | không                                                                                   |
| Còn lại (bug trong code)             | —                                     | 500              | `ErrorCode.INTERNAL_ERROR`   | `"Internal server error"` | không. Trước khi trả, `logger.error({ err }, "Unhandled error")` để mình đọc log tìm bug |

  Ví dụ body `{ "email": "abc" }` sai dạng email → `422 { "error": { "code": "VALIDATION_ERROR", "message": "Validation failed", "details": [{ "path": "email", "message": "Invalid email address" }] } }`.

- **Vì sao cần nhánh `INVALID_JSON`:** `express.json()` gặp body không phải JSON hợp lệ thì ném 1 lỗi riêng (có `type: "entity.parse.failed"`), không phải `AppError`. Thiếu nhánh này thì lỗi rơi xuống nhánh cuối, client gửi sai lại nhận 500 như thể server có bug.
- **Vì sao lỗi 500 không trả message gốc:** message của bug có thể chứa thông tin bên trong (đường dẫn file, câu SQL...). Client chỉ cần biết "server lỗi"; chi tiết nằm trong log.

<a id="p1-b1-health"></a>

### 1.6. `src/modules/health/health.routes.ts`: `export const healthRouter`

[→ Code mẫu](#p2-b1-health)

**File này để làm gì:** route `GET /health` trả lời "server còn sống". Docker healthcheck, load balancer, công cụ theo dõi uptime gọi route này định kỳ; không trả lời thì biết server chết. Cũng là route đầu tiên để thử server chạy được chưa.

**`export const healthRouter`**

- **Để làm gì:** 1 `Router` của Express chứa route `/health`. `app.ts` gắn nó vào app bằng `app.use(healthRouter)`.
- **Làm thế nào:**
  1. `export const healthRouter = Router()` (`Router` import từ `express`).
  2. `healthRouter.get("/health", (_req, res) => { res.json({ status: "ok", uptime: process.uptime() }) })`. `process.uptime()` là số giây process đã chạy, ví dụ `12.34`.
- Route này **không** cần đăng nhập và **không** gọi DB: DB chậm thì health vẫn trả lời nhanh.

<a id="p1-b1-pool"></a>

### 1.7. `src/db/pool.ts`: `pool`, `Db`, `withTransaction(fn)`

[→ Code mẫu](#p2-b1-pool)

**File này để làm gì:** chỗ duy nhất kết nối tới Postgres. Mọi file cần chạy SQL đều import từ đây: `pool.query("SELECT ...", [tham số])`.

**`export const pool`**

- **Để làm gì:** mở 1 connection tới Postgres mất vài chục ms. _Pool_ giữ sẵn tối đa 10 connection: ai cần chạy SQL thì mượn 1 connection, chạy xong trả lại cho người sau. Cả app dùng chung **1** pool.
- **Làm thế nào:**
  1. `export const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 10, connectionTimeoutMillis: 5_000, statement_timeout: 10_000 })`:
     - `max: 10`: tối đa 10 connection.
     - `connectionTimeoutMillis: 5_000`: cả 10 connection đang bận thì chờ tối đa 5 giây, quá thì báo lỗi.
     - `statement_timeout: 10_000`: 1 câu SQL chạy quá 10 giây thì Postgres huỷ.
  2. `pool.on("error", (err) => logger.error({ err }, "Unexpected idle PostgreSQL client error"))`. Không có listener này thì khi 1 connection đang rảnh bị lỗi (ví dụ restart DB), Node coi là lỗi không ai bắt và **crash cả server**.

**`export type Db = Pick<pg.Pool, "query">`**

- **Để làm gì:** kiểu "thứ có `.query()`". Cả `pool` lẫn 1 connection đang mở transaction đều thoả kiểu này.
- **Dùng thế nào:** từ bước 2, mọi hàm chạy SQL (trong các file `*.repo.ts`) nhận tham số cuối `db: Db = pool`, và chạy `db.query(...)` thay vì `pool.query(...)`. Gọi bình thường thì không truyền `db`, chạy trên pool. Cần nhiều câu SQL chạy chung 1 transaction thì truyền connection của transaction vào (xem `withTransaction` ngay dưới).

**`export const withTransaction = async <T>(fn: (tx: pg.PoolClient) => Promise<T>)` → `Promise<T>`**

- **Để làm gì:** _transaction_ là nhóm nhiều câu SQL "cùng thành công hoặc cùng huỷ": câu nào lỗi thì mọi câu trước đó cũng bị huỷ (`ROLLBACK`), DB trở về như chưa chạy gì. Ví dụ bước 4, đổi mật khẩu = `UPDATE users` + đăng xuất các thiết bị khác. Không có transaction, câu 1 xong mà câu 2 lỗi thì mật khẩu đã đổi nhưng kẻ gian vẫn đăng nhập. Cách dùng:

  ```ts
  await withTransaction(async (tx) => {
    await usersRepo.updatePassword(userId, hash, tx);
    await sessionsRepo.revokeAllForUser(userId, sessionId, tx);
  });
  ```

- **Làm thế nào:**
  1. `const client = await pool.connect()`: mượn riêng 1 connection. **Bắt buộc**, vì mỗi lần `pool.query` có thể chạy trên 1 connection khác nhau; `BEGIN` ở connection này mà `COMMIT` ở connection kia thì vô nghĩa.
  2. Trong `try`: `await client.query("BEGIN")` → `const result = await fn(client)` → `await client.query("COMMIT")` → `return result`.
  3. `catch (err)`: `await client.query("ROLLBACK")` rồi `throw err` (ném lại đúng lỗi đó cho nơi gọi xử lý).
  4. `finally`: `client.release()` (trả connection cho pool). Quên dòng này thì sau 10 lần pool hết connection, server treo.

<a id="p1-b1-migrate"></a>

### 1.8. `src/db/migrate.ts`: `export const migrate = async ()`

[→ Code mẫu](#p2-b1-migrate)

**File này để làm gì:** _migration_ là 1 file `.sql` mô tả 1 lần thay đổi cấu trúc DB, ví dụ bước 2 có `migrations/001_users_sessions.sql` tạo bảng `users`, `sessions`; bước 5 có `002_user_tokens.sql` tạo bảng `user_tokens`. Hàm `migrate()` chạy lúc server khởi động: file nào **chưa chạy** thì chạy, file nào chạy rồi thì bỏ qua. Nhờ đó DB trên máy bạn, máy đồng nghiệp và server thật luôn cùng cấu trúc, không ai phải tự gõ `CREATE TABLE`.

```
khởi động lần 1: chạy 001 → ghi "001 đã chạy" vào bảng schema_migrations
thêm file 002, khởi động lần 2: 001 có trong schema_migrations → bỏ qua; chạy 002 → ghi "002 đã chạy"
```

**`export const migrate = async ()` → `Promise<void>`**

- **Để làm gì:** chạy mỗi file `migrations/*.sql` **đúng 1 lần**, theo thứ tự tên file (`001_...` rồi `002_...`). File SQL lỗi thì ném lỗi, server không khởi động.
- **Làm thế nào:**
  1. Ở đầu file (ngoài hàm): `const dir = path.resolve(process.cwd(), "migrations")`, đường dẫn tuyệt đối tới thư mục `migrations/`.
  2. `const client = await pool.connect()`: cần 1 connection cố định để giữ khoá và chạy transaction.
  3. Mở `try`:
     1. `await client.query("SELECT pg_advisory_lock(727275)")`: khoá toàn DB theo 1 con số tự chọn. 2 server khởi động cùng lúc thì server sau đứng đợi tới khi server trước chạy xong, không chạy trùng migration.
     2. Tạo bảng ghi nhớ: `CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`.
     3. `SELECT name FROM schema_migrations`, đưa các tên vào `const applied = new Set(rows.map((r) => r.name))`.
     4. `const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()`.
     5. `for (const file of files)`: `applied.has(file)` thì `continue`. Chưa có thì đọc nội dung `await readFile(path.join(dir, file), "utf8")`, rồi trong `try`: `BEGIN` → `client.query(sql)` → `INSERT INTO schema_migrations(name) VALUES ($1)` với `[file]` → `COMMIT` → `logger.info({ file }, "Migration applied")`. `catch`: `ROLLBACK` rồi `throw err`.
  4. `finally`: `await client.query("SELECT pg_advisory_unlock(727275)").catch(() => {})` (mở khoá; lỗi lúc mở khoá thì bỏ qua), rồi `client.release()`.
- **Vì sao chạy file SQL và `INSERT` tên file trong cùng transaction:** file SQL lỗi giữa chừng thì cả 2 cùng huỷ, lần khởi động sau file đó chạy lại từ đầu. Không có transaction thì có thể bảng đã tạo một nửa mà chưa ghi tên, lần sau chạy lại bị lỗi "bảng đã tồn tại".
- **Bước này `migrations/` còn trống** nên `migrate()` chỉ tạo bảng `schema_migrations` rồi thôi. Thư mục phải tồn tại (đã tạo ở 0.1), không thì `readdir` báo lỗi `ENOENT`.

<a id="p1-b1-app"></a>

### 1.9. `src/app.ts`: `export const createApp = ()`

[→ Code mẫu](#p2-b1-app)

**File này để làm gì:** lắp ráp Express app: gắn middleware, gắn các router, gắn xử lý lỗi. **Chưa mở cổng** (`listen` nằm ở `server.ts`). Mỗi bước sau thêm tính năng thì mở file này gắn thêm router.

**`export const createApp = ()` → Express app**

- **Để làm gì:** trả 1 app hoàn chỉnh. `server.ts` gọi rồi `listen` để chạy thật; test gọi rồi đưa cho `supertest` để gửi request giả.
- **Làm thế nào:** `const app = express()`, rồi gắn theo **đúng thứ tự** dưới đây (Express chạy từ trên xuống), cuối cùng `return app`:
  1. `app.disable("x-powered-by")`: bỏ header `X-Powered-By: Express`, khỏi cho người ngoài biết server dùng gì.
  2. `app.use(helmet())`: thêm các header bảo mật mặc định cho mọi response.
  3. `app.use(cors({ origin: env.CORS_ORIGIN === "*" ? true : env.CORS_ORIGIN.split(",") }))`. _CORS_: trình duyệt chặn trang web ở domain A gọi API ở domain B, trừ khi server B cho phép. `origin: true` = cho mọi domain; mảng = chỉ các domain trong mảng.
  4. `app.use(express.json({ limit: "10kb" }))`: đọc body JSON và gán vào `req.body`. Giới hạn 10kb để chặn ai gửi body vài MB làm nghẽn server.
  5. `app.use(healthRouter)` (các bước sau gắn thêm router ở đây).
  6. `app.use(notFoundHandler)`: sau mọi router.
  7. `app.use(errorHandler)`: **luôn cuối cùng**.
- **Vì sao tách khỏi `server.ts`:** test gọi `createApp()` rồi dùng `supertest` gửi request thẳng vào app, không cần mở cổng thật.

<a id="p1-b1-server"></a>

### 1.10. `src/server.ts`: điểm chạy chương trình

[→ Code mẫu](#p2-b1-server)

**File này để làm gì:** file mà `pnpm dev` chạy (và `pnpm start` chạy bản build `dist/server.js`). Nó chạy migration, mở cổng, và khi bị tắt thì tắt êm: chờ request đang dở chạy xong, đóng kết nối DB rồi mới thoát. Không export gì.

**`const main = async ()`**

- **Để làm gì:** khởi động server theo đúng thứ tự.
- **Làm thế nào:**
  1. `await migrate()`: DB phải đúng cấu trúc trước khi nhận request.
  2. `const server = createApp().listen(env.PORT, () => logger.info(\`Server listening on :${env.PORT}\`))`.
  3. Viết `const shutdown = (signal: string) => { ... }`:
     1. `logger.info({ signal }, "Shutting down")`.
     2. `server.close(async () => { await pool.end().catch(() => {}); process.exit(0) })`: ngừng nhận request mới, chờ request đang chạy xong; xong hết thì đóng mọi connection DB rồi thoát.
     3. `setTimeout(() => process.exit(1), 10_000).unref()`: sau 10 giây mà vẫn chưa đóng xong thì ép thoát. `.unref()` để chính cái timer này không giữ process sống.
  4. `process.on("SIGTERM", () => shutdown("SIGTERM"))` và `process.on("SIGINT", () => shutdown("SIGINT"))`. `SIGINT` là tín hiệu khi bấm Ctrl+C, `SIGTERM` là khi Docker dừng container.

**Cuối file:** `main().catch((err) => { logger.fatal({ err }, "Failed to start"); process.exit(1) })`. Ví dụ chưa bật DB → `migrate()` lỗi → in log rõ ràng rồi thoát, không treo im lặng.

<a id="p1-b1-test"></a>

### 1.11. `tests/app.test.ts` + chạy thử

[→ Code mẫu](#p2-b1-test)

**File này để làm gì:** test tự động kiểm tra 3 mục tiêu của bước này. Dùng `vitest` để chạy test và `supertest` để gửi request giả vào app: `const res = await request(createApp()).get("/health")`, rồi kiểm tra `expect(res.status).toBe(200)`.

| Gọi                                                                   | Mong đợi                                    |
| --------------------------------------------------------------------- | ------------------------------------------- |
| `GET /health`                                                         | `200`, `body.status === "ok"`               |
| `GET /khong-co`                                                       | `404`, `body.error.code === ErrorCode.NOT_FOUND`    |
| `POST /health`, header `Content-Type: application/json`, body `{oops` | `400`, `body.error.code === ErrorCode.INVALID_JSON` |

Ca thứ 3 gửi body hỏng bằng `.set("Content-Type", "application/json").send("{oops")`.

**Kiểm tra cả bước:**

```bash
pnpm typecheck && pnpm check && pnpm test   # cả 3 phải xanh, test: 3 passed
pnpm dev                                    # log: "Server listening on :3000"
curl localhost:3000/health                  # {"status":"ok","uptime":...}
docker compose exec db psql -U app -d auth -c "\dt"   # thấy bảng schema_migrations
```

Bấm Ctrl+C → thấy log `Shutting down` rồi thoát. `pnpm dev` báo `Failed to start` kèm `ECONNREFUSED` → chưa bật DB, chạy `docker compose up -d` (0.4).

<a id="p1-b2"></a>

## Bước 2. Đăng ký, đăng nhập, phiên, `GET /me`

**Mục tiêu:** làm xong bước này thì gọi được 3 API:

- `POST /api/auth/register` với body `{ "email": "an@example.com", "password": "secret-123", "name": "An" }` → `201`, tạo tài khoản và đăng nhập luôn.
- `POST /api/auth/login` với body `{ "email": "an@example.com", "password": "secret-123" }` → `200`.
- `GET /api/me` kèm header `Authorization: Bearer <accessToken>` → `200`, trả thông tin của chính người đang đăng nhập.

Register và login trả cùng 1 dạng:

```json
{
  "user": {
    "id": "3f2c8a1e-5b7d-4e9a-9c1f-2a6b8d0e4f13",
    "email": "an@example.com",
    "emailVerified": false,
    "name": "An",
    "avatarUrl": null,
    "role": "user",
    "createdAt": "2026-12-07T08:00:00.000Z"
  },
  "tokens": {
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refreshToken": "9b1d...-uuid-của-phiên.Xk9fQ2pL...(43 ký tự)",
    "expiresIn": 900
  }
}
```

**Khái niệm dùng trong bước này:**

- **Hash mật khẩu:** biến mật khẩu thành một chuỗi không đảo ngược được. DB chỉ lưu chuỗi này. Lúc login, server hash lại mật khẩu người dùng gõ rồi so với chuỗi trong DB.
- **Salt:** chuỗi ngẫu nhiên trộn vào mật khẩu trước khi hash, để 2 người cùng đặt `123456` vẫn ra 2 hash khác nhau.
- **Phiên (session):** 1 lần đăng nhập trên 1 thiết bị = 1 dòng trong bảng `sessions`. Đăng nhập trên điện thoại và laptop = 2 phiên.
- **Access token (JWT):** chuỗi client gửi kèm mọi request để chứng minh "tôi là user X". JWT = JSON + chữ ký của server. Server kiểm tra chữ ký đúng là tin, không cần tra DB.
- **Refresh token:** chuỗi dùng để xin access token mới khi access token hết hạn (sau 15 phút). Route `/auth/refresh` làm ở bước 3.
- **Middleware:** hàm Express chạy **trước** handler. Ví dụ `requireAuth` kiểm tra token, hợp lệ mới cho request đi tiếp vào handler.
- **repo / service / routes:** `*.repo.ts` chỉ chứa câu SQL. `*.service.ts` chứa logic (kiểm tra, ném lỗi). `*.routes.ts` nhận HTTP request, kiểm tra body, gọi service, trả response.

**Luồng đăng ký / đăng nhập:**

```
register: zod kiểm tra body → hashPassword(password) → INSERT users → startSession(user)
login:    zod kiểm tra body → SELECT user theo email → verifyPassword → startSession(user)

startSession(user):
  secret_1 = 32 byte ngẫu nhiên (43 ký tự base64url)
  INSERT sessions (user_id, token_hash = sha256(secret_1), user_agent, ip, expires_at = bây giờ + 30 ngày)
    → DB sinh mã phiên S1 (UUID)
  AT1 (accessToken)  = JWT { sub: userId, sid: S1, role }, ký HS256, sống 15 phút
  RT1 (refreshToken) = "S1.secret_1"  (gồm <sessionId>.<secret>)
```

**Luồng `GET /api/me`:**

```
request → requireAuth: đọc header "Bearer xxx" → verifyAccessToken → req.auth = { userId, sessionId, role }
        → meRouter → MeService.getProfile(userId) → SELECT users → toPublicUser → 200 JSON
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

**Để làm gì:** thêm 3 biến dùng để ký và đặt hạn cho token.

| Biến                       | Giá trị dev                                 | Ý nghĩa                                                                                   |
| -------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `JWT_SECRET`               | chuỗi ngẫu nhiên **≥ 32 ký tự**, bắt buộc   | Khoá bí mật để ký access token. Ai có khoá này tự ký được token của bất kỳ user nào        |
| `ACCESS_TOKEN_TTL_MINUTES` | `15`                                        | Access token sống bao nhiêu phút                                                          |
| `REFRESH_TOKEN_TTL_DAYS`   | `30`                                        | Phiên (refresh token) sống bao nhiêu ngày nếu không dùng                                   |

**Làm thế nào:**

1. Tạo secret: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`, dán vào `JWT_SECRET` trong `.env`. Thêm 3 dòng tương ứng vào `.env.example`.
2. Trong `schema` của `env.ts` thêm:
   - `JWT_SECRET: z.string().min(32, "JWT_SECRET phải dài ít nhất 32 ký tự")`: không có mặc định, thiếu là server không chạy. Ngắn hơn 32 ký tự thì dò được bằng brute force (thử lần lượt mọi chuỗi).
   - `ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(15)`.
   - `REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30)`.

<a id="p1-b2-2"></a>

### 2.2. `src/errors.ts`

[→ Code mẫu](#p2-b2-errors)

**Để làm gì:** service gặp tình huống sai thì `throw` một lớp lỗi có sẵn HTTP status, `errorHandler` (1.5) tự đổi thành JSON. Ví dụ `throw new ConflictError("Email already registered", ErrorCode.EMAIL_TAKEN)` → client nhận:

```json
409 { "error": { "code": "EMAIL_TAKEN", "message": "Email already registered" } }
```

**`ErrorCode`**: thêm các mã bước này dùng:

- `BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `CONFLICT`: mã mặc định của 4 lớp lỗi dưới.
- `EMAIL_TAKEN` (đăng ký email đã có), `INVALID_CREDENTIALS` (sai email/mật khẩu), `INVALID_TOKEN` (access token sai/hết hạn), `USER_NOT_FOUND` (token còn hạn nhưng user đã bị xoá).

Viết thêm vào enum, ví dụ `EMAIL_TAKEN = "EMAIL_TAKEN",`.

Thêm 4 lớp con của `AppError`, cùng kiểu với `NotFoundError` ở 1.4:

| Lớp                        | Status | `message` mặc định          | `code` mặc định |
| -------------------------- | ------ | --------------------------- | --------------- |
| `export class BadRequestError`   | 400    | `"Bad request"`             | `ErrorCode.BAD_REQUEST`   |
| `export class UnauthorizedError` | 401    | `"Authentication required"` | `ErrorCode.UNAUTHORIZED`  |
| `export class ForbiddenError`    | 403    | `"Forbidden"`               | `ErrorCode.FORBIDDEN`     |
| `export class ConflictError`     | 409    | `"Conflict"`                | `ErrorCode.CONFLICT`      |

**Làm thế nào:** mỗi lớp viết giống nhau, ví dụ `BadRequestError`: `constructor(message = "Bad request", code: ErrorCode = ErrorCode.BAD_REQUEST) { super(400, message, code); }`.

Chỗ ném lỗi truyền `code` riêng cho từng tình huống (`ErrorCode.EMAIL_TAKEN`, `ErrorCode.INVALID_CREDENTIALS`...). Client dùng `code` để `switch` hiện thông báo, không dùng `message` (message có thể đổi chữ bất cứ lúc nào).

<a id="p1-b2-3"></a>

### 2.3. `migrations/001_users_sessions.sql`

[→ Code mẫu](#p2-b2-001-users-sessions)

**Để làm gì:** tạo 2 bảng. `users` = mỗi dòng 1 tài khoản. `sessions` = mỗi dòng 1 thiết bị đang đăng nhập. Không cần chạy tay: khởi động server (hoặc chạy test) là `migrate()` (1.8) tự chạy file này đúng 1 lần.

**Bảng `users`:**

| Cột                        | Kiểu                                                            | Để làm gì                                                                                          |
| -------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `id`                       | `UUID PRIMARY KEY DEFAULT gen_random_uuid()`                    | Khoá chính, Postgres tự sinh. Dùng UUID thay vì số 1, 2, 3...: người ngoài không đoán được id user khác |
| `email`                    | `TEXT NOT NULL UNIQUE`                                          | Email đăng nhập. `UNIQUE`: DB từ chối 2 dòng cùng email. **Luôn lưu chữ thường** (2.11)             |
| `email_verified_at`        | `TIMESTAMPTZ`                                                   | Lúc xác minh email (bước 5). `NULL` = chưa xác minh                                                |
| `password_hash`            | `TEXT NOT NULL`                                                 | Kết quả `hashPassword` (2.4). Không bao giờ lưu mật khẩu gốc. Bước 7 (file 02) sẽ cho phép NULL    |
| `name`                     | `TEXT NOT NULL`                                                 | Tên hiển thị                                                                                       |
| `avatar_url`               | `TEXT`                                                          | Link ảnh đại diện. `NULL` = chưa có ảnh                                                            |
| `role`                     | `TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin'))` | Quyền. `CHECK`: DB từ chối giá trị khác `user`/`admin`                                             |
| `created_at`, `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT now()`                            | Lúc tạo / lúc sửa gần nhất. `TIMESTAMPTZ` = thời điểm có múi giờ                                    |

**Bảng `sessions`:**

| Cột                                                       | Để làm gì                                                                                          |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`           | Id phiên. Là nửa đầu của refresh token (`<id>.<secret>`)                                           |
| `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE` | Phiên của user nào. `ON DELETE CASCADE`: xoá user thì Postgres tự xoá mọi phiên của user đó   |
| `token_hash TEXT NOT NULL`                                | `sha256` của nửa sau refresh token. **Không lưu token gốc**: lộ DB thì kẻ gian vẫn không có token  |
| `user_agent TEXT`, `ip TEXT`                              | Trình duyệt / thiết bị và IP lúc đăng nhập. Hiện ở màn "Thiết bị đang đăng nhập" (bước 3)          |
| `created_at`, `last_used_at` `TIMESTAMPTZ NOT NULL DEFAULT now()` | Lúc đăng nhập / lúc refresh gần nhất                                                       |
| `expires_at TIMESTAMPTZ NOT NULL`                         | Phiên hết hạn lúc nào                                                                              |
| `revoked_at TIMESTAMPTZ`                                  | Lúc bị đăng xuất / thu hồi. `NULL` = còn hiệu lực                                                  |

Cuối file thêm index: `CREATE INDEX sessions_user_active ON sessions (user_id) WHERE revoked_at IS NULL;`. Index giúp tìm nhanh theo `user_id`; `WHERE revoked_at IS NULL` (partial index) chỉ đưa phiên còn sống vào index, vì các câu "liệt kê / thu hồi phiên của user" ở bước 3 chỉ cần phiên còn sống.

<a id="p1-b2-4"></a>

### 2.4. `src/lib/password.ts`: `hashPassword`, `verifyPassword`, `DUMMY_PASSWORD_HASH`

[→ Code mẫu](#p2-b2-password)

**File này để làm gì:** register cần biến mật khẩu thành hash trước khi lưu; login cần kiểm tra mật khẩu người dùng gõ có khớp hash trong DB không.

```
register:  "secret-123" → hashPassword → "scrypt:9f1c...(salt):a83b...(hash)" → lưu vào users.password_hash
login:     "secret-123" + users.password_hash → verifyPassword → true / false
```

Dùng `scrypt` có sẵn trong `node:crypto` (import `randomBytes`, `scrypt`, `timingSafeEqual`), không cần cài thư viện.

**Hằng số:**

- `KEY_LEN = 64`: hash dài 64 byte.
- `PARAMS = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }`: tham số scrypt theo khuyến nghị OWASP. `N` càng lớn càng chậm và tốn RAM. `maxmem` 64MB vì mặc định của Node chỉ 32MB, không đủ cho `N = 2¹⁵` (sẽ báo lỗi memory limit).

**`derive(password, salt)` → `Promise<Buffer>`**

- **Để làm gì:** chạy scrypt. Cả `hashPassword` lẫn `verifyPassword` đều cần bước này, nên tách ra 1 hàm.
- **Làm thế nào:** `scrypt` của Node dùng callback, nên bọc trong Promise: `return new Promise((resolve, reject) => { scrypt(password, salt, KEY_LEN, PARAMS, (err, key) => err ? reject(err) : resolve(key)); })`.

**`export const hashPassword = async (password)` → `Promise<string>`**

- **Để làm gì:** register (2.12), đổi mật khẩu (bước 4), quên mật khẩu (bước 5) gọi hàm này để có chuỗi lưu vào `password_hash`.
- **Làm thế nào:**
  1. `const salt = randomBytes(16)`: 16 byte ngẫu nhiên, mỗi lần gọi một khác.
  2. `const key = await derive(password, salt)`.
  3. Trả `` `scrypt:${salt.toString("hex")}:${key.toString("hex")}` ``. Phải lưu salt cùng hash, vì lúc verify cần đúng salt đó. Ghi chữ `scrypt` ở đầu để sau này đổi thuật toán vẫn biết hash cũ là loại nào.
- **Vì sao scrypt, không dùng `sha256`:** scrypt chậm có chủ đích (~50–100ms) và tốn RAM (~32MB), nên kẻ gian lấy được DB cũng mất rất lâu mới thử hết các mật khẩu phổ biến. Nó chạy trên thread pool của Node nên không làm treo các request khác.

**`export const verifyPassword = async (password, stored)` → `Promise<boolean>`**

- **Để làm gì:** login (2.12) kiểm tra mật khẩu gõ vào có khớp `password_hash` không.
- **Làm thế nào:**
  1. `const [scheme, saltHex, keyHex] = stored.split(":")`. `scheme !== "scrypt"` hoặc thiếu `saltHex` / `keyHex` → `return false`.
  2. `const expected = Buffer.from(keyHex, "hex")`.
  3. `const actual = await derive(password, Buffer.from(saltHex, "hex"))`: băm lại mật khẩu vừa gõ với **đúng salt cũ**.
  4. `return expected.length === actual.length && timingSafeEqual(expected, actual)`.
- **Vì sao không dùng `===`:** `===` dừng ngay ở byte khác đầu tiên, nên so sai ở byte 1 nhanh hơn sai ở byte 60. Kẻ gian đo thời gian là đoán dần được. `timingSafeEqual` luôn so hết mọi byte. Nó ném lỗi khi 2 Buffer khác độ dài, nên phải so độ dài trước.

**`export const DUMMY_PASSWORD_HASH = hashPassword("dummy-password-for-timing")`** → `Promise<string>`

- **Để làm gì:** login với email không tồn tại thì không có `password_hash` để so. Lúc đó login vẫn gọi `verifyPassword` với hash giả này, để mất ~80ms như email có thật (xem "Vì sao" ở 2.12).
- Không `await`: hằng này là một Promise, tạo 1 lần khi file được import. Chỗ dùng viết `await DUMMY_PASSWORD_HASH`.

<a id="p1-b2-5"></a>

### 2.5. `src/lib/crypto.ts`

[→ Code mẫu](#p2-b2-crypto)

**File này để làm gì:** 3 hàm nhỏ cho token: sinh chuỗi ngẫu nhiên (phần bí mật của refresh token, token trong link email ở bước 5), băm token trước khi lưu DB, so sánh chuỗi bí mật. Import `createHash`, `randomBytes`, `timingSafeEqual` từ `node:crypto`.

**`export const randomToken = (bytes = 32)` → `string`**

- **Để làm gì:** sinh chuỗi không ai đoán được, ví dụ `"Xk9fQ2pLm..."` (43 ký tự với 32 byte). Dùng làm phần `secret` của refresh token (2.7).
- **Làm thế nào:** `return randomBytes(bytes).toString("base64url")`. `base64url` chỉ gồm chữ, số, `-`, `_` nên đặt thẳng vào URL được.

**`export const sha256 = (value)` → `string`**

- **Để làm gì:** DB chỉ lưu hash của token, không lưu token gốc (`sessions.token_hash`). Client gửi token lên thì băm lại rồi so với DB.
- **Làm thế nào:** `return createHash("sha256").update(value).digest("hex")`. Kết quả là chuỗi hex 64 ký tự.

**`export const safeEqual = (a, b)` → `boolean`**

- **Để làm gì:** so 2 chuỗi bí mật mà không lộ thông tin qua thời gian (lý do giống `timingSafeEqual` ở 2.4). Phase 3 (OTP) dùng để so mã OTP.
- **Làm thế nào:** `const x = Buffer.from(a)`, `const y = Buffer.from(b)`, `return x.length === y.length && timingSafeEqual(x, y)`.

**Vì sao token chỉ cần SHA-256 mà mật khẩu phải dùng scrypt?** Token là 32 byte ngẫu nhiên (2²⁵⁶ khả năng), không ai thử hết nổi dù băm nhanh. Mật khẩu do người đặt nên hay trùng các chuỗi phổ biến (`123456`, `matkhau`...), phải băm chậm để thử từng cái cũng tốn thời gian.

<a id="p1-b2-6"></a>

### 2.6. `src/modules/users/users.repo.ts`

[→ Code mẫu](#p2-b2-users-repo)

**File này để làm gì:** mọi câu SQL với bảng `users` nằm ở đây. Service chỉ gọi `usersRepo.findByEmail(email)`, không tự viết SQL.

- **`export enum Role { USER = "user", ADMIN = "admin" }`**: quyền của user. File khác (token, middleware phân quyền, admin route, test) import `Role` từ đây và viết `Role.ADMIN` thay vì gõ chuỗi `"admin"`. Giá trị vẫn là chuỗi `"user"` / `"admin"`, khớp cột `role` trong DB.
- **`export interface UserRow`**: kiểu của 1 dòng `SELECT * FROM users`. Tên field giữ nguyên snake_case như cột DB: `id: string`, `email: string`, `email_verified_at: Date | null`, `password_hash: string`, `name: string`, `avatar_url: string | null`, `role: Role`, `created_at: Date`, `updated_at: Date`.

**`export const toPublicUser = (u: UserRow)`** → object trả cho client

- **Để làm gì:** mọi API trả thông tin user (register, login, `GET /me`...) đều đi qua hàm này. Nó bỏ `password_hash` và đổi tên sang camelCase cho client dễ dùng.
- **Làm thế nào:** trả `{ id: u.id, email: u.email, emailVerified: u.email_verified_at !== null, name: u.name, avatarUrl: u.avatar_url, role: u.role, createdAt: u.created_at }`.

**`export type PublicUser = ReturnType<typeof toPublicUser>`**: kiểu của object trên, TS tự suy ra từ hàm nên khỏi khai báo lại.

**`export const usersRepo`**: object gồm 3 hàm. Mỗi hàm có tham số cuối `db: Db = pool` (xem `Db` ở 1.7): gọi bình thường thì chạy trên `pool`, muốn chạy trong transaction thì truyền `tx` vào.

Câu SQL luôn dùng `$1`, `$2` và truyền giá trị ở mảng thứ 2 của `db.query`, **không** ghép chuỗi kiểu `` `WHERE email = '${email}'` ``. Ghép chuỗi thì người dùng gõ `' OR 1=1 --` vào ô email là sửa được câu SQL (SQL injection).

**`findById(id, db = pool)` → `Promise<UserRow | undefined>`**

- **Để làm gì:** `GET /api/me` lấy thông tin user theo `userId` nằm trong access token.
- **Làm thế nào:** `const { rows } = await db.query<UserRow>("SELECT * FROM users WHERE id = $1", [id])`, trả `rows[0]` (không có dòng nào thì là `undefined`).

**`findByEmail(email, db = pool)` → `Promise<UserRow | undefined>`**

- **Để làm gì:** login tìm user theo email người dùng gõ (email đã được schema chuyển thành chữ thường).
- **Làm thế nào:** như `findById`, điều kiện `WHERE email = $1`.

**`create({ email, passwordHash, name }, db = pool)` → `Promise<UserRow>`**

- **Để làm gì:** register thêm tài khoản mới.
- **Làm thế nào:** `INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3) RETURNING *`. `RETURNING *` trả luôn dòng vừa tạo (có `id`, `role`, `created_at` do DB sinh). Trả `rows[0] as UserRow`.
- Email đã có → Postgres ném lỗi có `code: "23505"` (vi phạm `UNIQUE`). Hàm này không bắt, để service (2.12) bắt.

<a id="p1-b2-7"></a>

### 2.7. `src/modules/auth/tokens.ts`

[→ Code mẫu](#p2-b2-tokens)

**File này để làm gì:** tạo và đọc 2 loại token. Dùng thư viện `jsonwebtoken` (`import jwt from "jsonwebtoken"`).

```
startSession (2.9):  signAccessToken({ userId, sessionId, role })      → "eyJhbGciOi..."  (access token)
                     formatRefreshToken(sessionId, newRefreshSecret()) → "<sessionId>.<secret>"  (refresh token)
requireAuth (2.10):  verifyAccessToken("eyJhbGciOi...") → { userId, sessionId, role } hoặc null
bước 3 (refresh):    parseRefreshToken("<sessionId>.<secret>") → { sessionId, secret } hoặc null
```

- **`export interface AccessClaims { userId: string; sessionId: string; role: Role }`**: những gì server biết về người gọi sau khi đọc access token. `sessionId` cho biết request đến từ thiết bị nào (bước 3 dùng để đánh dấu "thiết bị hiện tại").
- **`export interface Tokens { accessToken: string; refreshToken: string; expiresIn: number }`**: thứ client nhận sau register / login / refresh. `expiresIn` = số giây access token còn sống (`900` = 15 phút), client dựa vào đó để biết lúc nào phải refresh.
- **`export const accessTtlSeconds = () => env.ACCESS_TOKEN_TTL_MINUTES * 60`**: hạn access token tính bằng giây. Dùng chung cho hạn trong JWT và `expiresIn`, để 2 số luôn khớp.

**`export const signAccessToken = (c: AccessClaims)` → `string`**

- **Để làm gì:** tạo access token sau khi đăng nhập thành công. Ví dụ `"eyJhbGciOiJIUzI1NiIs..."`, giải mã phần giữa ra `{ "sid": "<sessionId>", "role": "user", "sub": "<userId>", "iat": 1765094400, "exp": 1765095300 }`.
- **Làm thế nào:** `jwt.sign({ sid: c.sessionId, role: c.role }, env.JWT_SECRET, { subject: c.userId, algorithm: "HS256", expiresIn: accessTtlSeconds() })`.
  - `subject` ghi `userId` vào claim chuẩn `sub` (claim = 1 field trong JWT).
  - `HS256` = ký bằng 1 khoá bí mật (`JWT_SECRET`).
  - `jsonwebtoken` tự thêm `iat` (lúc tạo) và `exp` (lúc hết hạn).
- **Chỉ nhét vào JWT những gì cần.** Nội dung JWT chỉ là base64, ai cũng giải mã đọc được (chữ ký chỉ chống **sửa**, không chống **đọc**). Không bao giờ để email, SĐT hay thông tin nhạy cảm trong đó.

**`export const verifyAccessToken = (token)` → `AccessClaims | null`**

- **Để làm gì:** `requireAuth` (2.10) gọi để kiểm tra access token client gửi lên: đúng chữ ký, còn hạn thì lấy ra `userId`, `sessionId`, `role`. Không ném lỗi, sai thì trả `null` để middleware tự quyết định lỗi gì.
- **Làm thế nào:**
  1. Trong `try`: `const p = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] })`. Sai chữ ký, hết hạn, chuỗi rác → `jwt.verify` ném lỗi.
  2. `typeof p === "string"`, hoặc không có `p.sub`, hoặc `typeof p.sid !== "string"` → `return null`.
  3. `!Object.values(Role).includes(p.role)` (role không phải `Role.USER` / `Role.ADMIN`) → `return null`. `Object.values(Role)` = mảng `["user", "admin"]`. File này import `Role` dạng giá trị (`import { Role }`, không phải `import type`) vì dùng nó lúc chạy.
  4. `return { userId: p.sub, sessionId: p.sid, role: p.role }`.
  5. `catch` → `return null`.
- **Bắt buộc ghi `algorithms: ["HS256"]`.** Thiếu dòng này thì kẻ gian gửi token có header `"alg": "none"` (không có chữ ký) và có thể được chấp nhận.

**`export const newRefreshSecret = ()` → `string`**

- **Để làm gì:** sinh phần bí mật của refresh token. **Làm thế nào:** `return randomToken(32)`.

**`export const formatRefreshToken = (sessionId, secret)` → `string`**

- **Để làm gì:** ghép thành refresh token gửi cho client, ví dụ `"9b1d...-uuid.Xk9fQ2pL..."`. **Làm thế nào:** `` return `${sessionId}.${secret}` ``.

**`export const parseRefreshToken = (token)` → `{ sessionId, secret } | null`**

- **Để làm gì:** bước 3: client gửi refresh token lên (refresh, logout), tách lại thành 2 phần để tìm phiên theo `sessionId` rồi so `sha256(secret)` với `token_hash`.
- **Làm thế nào:**
  1. `const [sessionId, secret, ...rest] = token.split(".")`.
  2. Trả `null` nếu: thiếu `sessionId`, thiếu `secret`, `rest.length > 0` (có hơn 2 phần), hoặc `sessionId` không khớp regex UUID `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`.
  3. Còn lại trả `{ sessionId, secret }`.
- **Vì sao kiểm tra UUID:** chuỗi rác đi vào `WHERE id = $1` (cột kiểu `uuid`) thì Postgres báo lỗi kiểu dữ liệu → server trả `500` thay vì `401`.

**Vì sao gắn `sessionId` vào refresh token?** Để tìm phiên bằng khoá chính (`WHERE id = ...`), rồi mới so hash. Nếu token chỉ có secret thì phải tìm `WHERE token_hash = ...`, và khi phát hiện token cũ bị dùng lại (bước 3) sẽ không biết nó thuộc phiên nào để thu hồi.

<a id="p1-b2-8"></a>

### 2.8. `src/modules/auth/sessions.repo.ts`

[→ Code mẫu](#p2-b2-sessions-repo)

**File này để làm gì:** câu SQL với bảng `sessions`. Bước này chỉ cần tạo phiên; bước 3 thêm tìm, xoay vòng, thu hồi phiên.

- **`export interface SessionRow`**: kiểu của 1 dòng bảng `sessions`: `id: string`, `user_id: string`, `token_hash: string`, `user_agent: string | null`, `ip: string | null`, `created_at: Date`, `last_used_at: Date`, `expires_at: Date`, `revoked_at: Date | null`.
- **`export const sessionsRepo`**: object, bước này có 1 hàm:

**`create({ userId, tokenHash, userAgent?, ip?, ttlDays }, db = pool)` → `Promise<SessionRow>`**

- **Để làm gì:** register / login thành công thì thêm 1 dòng phiên = 1 thiết bị vừa đăng nhập.
- **Làm thế nào:**

  ```sql
  INSERT INTO sessions (user_id, token_hash, user_agent, ip, expires_at)
  VALUES ($1, $2, $3, $4, now() + make_interval(days => $5))
  RETURNING *
  ```

  Mảng giá trị: `[input.userId, input.tokenHash, input.userAgent ?? null, input.ip ?? null, input.ttlDays]`. `?? null` vì `pg` cần `null` để lưu NULL. Trả `rows[0] as SessionRow`.
- **Vì sao tính `expires_at` trong SQL (`now() + ...`):** dùng giờ của DB, nên mọi chỗ so `expires_at > now()` đều cùng 1 đồng hồ, không lệch với giờ của máy chạy Node.

<a id="p1-b2-9"></a>

### 2.9. `src/modules/auth/session.service.ts`: `ClientInfo`, `startSession(user, client, db?)`

[→ Code mẫu](#p2-b2-session-service)

**File này để làm gì:** chỗ duy nhất "tạo phiên + cấp cặp token". Đăng ký, đăng nhập bằng mật khẩu (2.12) và các phase sau (Google, OTP, Zalo) đều gọi `startSession` sau khi đã biết user là ai.

**`export interface ClientInfo { userAgent?: string; ip?: string }`**

- **Để làm gì:** thông tin thiết bị đang đăng nhập, ví dụ `{ userAgent: "Mozilla/5.0 (iPhone; ...)", ip: "1.2.3.4" }`. Lưu vào phiên để màn "Thiết bị đang đăng nhập" (bước 3) hiện được "iPhone, đăng nhập từ 1.2.3.4". Route lấy từ request bằng `clientInfo(req)` (2.10).

**`export const startSession = async (user, client, db = pool)` → `Promise<Tokens>`**

- **Để làm gì:** user vừa đăng ký / đăng nhập thành công → tạo 1 dòng `sessions` và trả `{ accessToken, refreshToken, expiresIn }` cho client.
- **Nhận:** `user: Pick<UserRow, "id" | "role">` (chỉ cần `id` và `role`), `client: ClientInfo`, `db` (truyền `tx` khi cần tạo phiên chung transaction với việc khác).
- **Làm thế nào:**
  1. `const secret = newRefreshSecret()`.
  2. `const session = await sessionsRepo.create({ userId: user.id, tokenHash: sha256(secret), userAgent: client.userAgent?.slice(0, 255), ip: client.ip, ttlDays: env.REFRESH_TOKEN_TTL_DAYS }, db)`. Cắt `userAgent` tối đa 255 ký tự để client không nhét chuỗi vài KB vào DB.
  3. Trả:
     - `accessToken: signAccessToken({ userId: user.id, sessionId: session.id, role: user.role })`
     - `refreshToken: formatRefreshToken(session.id, secret)`: đây là lần duy nhất `secret` gốc rời server; DB chỉ giữ `sha256(secret)`.
     - `expiresIn: accessTtlSeconds()`

<a id="p1-b2-10"></a>

### 2.10. `src/types/express.d.ts` + `src/middleware/auth.ts`

→ Code mẫu: [`express.d.ts`](#p2-b2-express-d) · [`auth.ts`](#p2-b2-auth)

**`src/types/express.d.ts`**

- **Để làm gì:** `requireAuth` gắn thông tin người gọi vào `req.auth`, nhưng TypeScript không biết `Request` của Express có field `auth`, nên báo lỗi. File này khai báo thêm field đó.
- **Làm thế nào:** `import type { AccessClaims } from "@/modules/auth/tokens";` rồi `declare global { namespace Express { interface Request { auth?: AccessClaims } } }`. Có dấu `?` vì route không gắn `requireAuth` thì không có `req.auth`.

**`src/middleware/auth.ts`**: **File này để làm gì:** giúp route biết **ai** đang gọi API.

**`export const requireAuth: RequestHandler`** (middleware)

- **Để làm gì:** gắn trước các route cần đăng nhập (`/api/me`...). Client gửi header `Authorization: Bearer eyJhbGciOi...`. Token hợp lệ → `req.auth = { userId, sessionId, role }` rồi cho đi tiếp vào handler; không hợp lệ → `401`, handler không chạy.
- **Làm thế nào:** viết `(req, _res, next) => { ... }`:
  1. `const header = req.headers.authorization`.
  2. `const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined` (`"Bearer "` dài 7 ký tự).
  3. Không có `token` → `return next(new UnauthorizedError("Missing bearer token"))` → client nhận `401 UNAUTHORIZED`.
  4. `const claims = verifyAccessToken(token)`. Ra `null` → `return next(new UnauthorizedError("Invalid or expired token", ErrorCode.INVALID_TOKEN))` → `401 INVALID_TOKEN`.
  5. `req.auth = claims`, rồi `next()`.
  - Gọi `next(err)` thì Express bỏ qua handler, nhảy thẳng tới `errorHandler` (1.5) để trả JSON lỗi.
- **Code `INVALID_TOKEN` rất quan trọng với client:** gặp code này nghĩa là access token hết hạn → client gọi `/auth/refresh` lấy token mới rồi gọi lại, không đá người dùng ra màn đăng nhập. Còn `UNAUTHORIZED` = chưa đăng nhập.

**`export const currentAuth = (req)` → `AccessClaims`**

- **Để làm gì:** trong handler lấy người đang gọi: `const { userId } = currentAuth(req)`. `req.auth` có kiểu `AccessClaims | undefined`, hàm này bỏ `undefined` đi cho khỏi phải viết `req.auth!`.
- **Làm thế nào:** `if (!req.auth) throw new UnauthorizedError(); return req.auth;`.

**`export const clientInfo = (req)` → `ClientInfo`**

- **Để làm gì:** route register / login lấy thông tin thiết bị từ request để truyền cho service, lưu vào phiên.
- **Làm thế nào:** `return { userAgent: req.get("user-agent"), ip: req.ip }`.

<a id="p1-b2-11"></a>

### 2.11. `src/modules/auth/auth.schema.ts`

[→ Code mẫu](#p2-b2-auth-schema)

**File này để làm gì:** kiểm tra body JSON client gửi lên register / login **trước khi** vào service. Body thiếu field, sai kiểu, email sai định dạng thì chặn ngay ở đây.

**Zod hoạt động thế nào:** schema mô tả "body đúng trông như thế nào". Route gọi `registerSchema.parse(req.body)`:

- Đúng → trả object **đã làm sạch** (đã trim, đã chuyển chữ thường...) và đúng kiểu TypeScript.
- Sai → ném `ZodError`. `errorHandler` (1.5) đổi thành `422`:

  ```json
  { "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [{ "path": "password", "message": "..." }] } }
  ```

Import `z` từ `zod`. Khai báo theo thứ tự:

- **`email`** = `z.email().max(254).transform((e) => e.toLowerCase())`. Dùng chung cho register, login (và quên mật khẩu ở bước 5). `transform` đổi giá trị sau khi kiểm tra: `"An@Example.com"` → `"an@example.com"`, nhờ đó 2 cách gõ là cùng 1 tài khoản. 254 là độ dài tối đa của email theo chuẩn.
- **`export const passwordSchema`** = `z.string().min(8).max(128)`. Mật khẩu mới phải 8–128 ký tự. Bước 4 (đổi mật khẩu) import lại. Có giới hạn trên vì scrypt băm chuỗi 1MB cũng rất tốn CPU.
- **`export const registerSchema`** = `z.object({ email, password: passwordSchema, name: z.string().trim().min(1).max(100) })`. Dùng ở `POST /api/auth/register`.
  - Body hợp lệ: `{ "email": "An@Example.com", "password": "secret-123", "name": "  An  " }` → `parse` trả `{ email: "an@example.com", password: "secret-123", name: "An" }`.
  - `"password": "123"` → `422`, `details[0].path` là `"password"`. `"name": "   "` → trim xong còn rỗng → `422`.
- **`export const loginSchema`** = `z.object({ email, password: z.string().min(1).max(128) })`. Dùng ở `POST /api/auth/login`. Chỉ cần mật khẩu không rỗng, **không** bắt tối thiểu 8: quy tắc mật khẩu có thể đổi sau này, user đặt mật khẩu theo quy tắc cũ vẫn phải đăng nhập được.
- **`export type RegisterInput = z.infer<typeof registerSchema>`**, **`export type LoginInput = z.infer<typeof loginSchema>`**. `z.infer` sinh kiểu TypeScript từ schema (ví dụ `{ email: string; password: string; name: string }`), service dùng làm kiểu tham số, khỏi khai báo 2 lần.

<a id="p1-b2-12"></a>

### 2.12. `src/modules/auth/auth.service.ts`: `class AuthService`

[→ Code mẫu](#p2-b2-auth-service)

**File này để làm gì:** logic đăng ký và đăng nhập. Route (2.13) kiểm tra body xong thì gọi 2 method ở đây.

**Hằng số:** `PG_UNIQUE_VIOLATION = "23505"`: mã lỗi Postgres trả khi `INSERT` vi phạm `UNIQUE` (ở đây là email trùng).

**`export class AuthService`**: bước này có 2 method.

**`register = async (input: RegisterInput, client: ClientInfo)` → `Promise<{ user: PublicUser; tokens: Tokens }>`**

- **Để làm gì:** `POST /api/auth/register`: tạo tài khoản rồi đăng nhập luôn (trả token), người dùng không phải login thêm lần nữa.
- **Lỗi:** email đã có → `409 EMAIL_TAKEN`.
- **Làm thế nào:**
  1. `const passwordHash = await hashPassword(input.password)`. Đặt **ngoài** `try`, vì `catch` bên dưới chỉ dành cho lỗi của `INSERT`.
  2. `try`:
     - `const user = await usersRepo.create({ email: input.email, passwordHash, name: input.name })`.
     - `return { user: toPublicUser(user), tokens: await startSession(user, client) }`.
  3. `catch (err)`: `(err as { code?: string }).code === PG_UNIQUE_VIOLATION` → `throw new ConflictError("Email already registered", ErrorCode.EMAIL_TAKEN)`. Lỗi khác → `throw err` (để `errorHandler` trả 500).
- **Vì sao không `findByEmail` trước để kiểm tra trùng?** 2 request đăng ký cùng email chạy cùng lúc thì cả 2 đều thấy "chưa có", rồi cả 2 `INSERT`. Chỉ ràng buộc `UNIQUE` của DB chặn được chắc chắn, nên cứ `INSERT` rồi bắt lỗi.

**`login = async (input: LoginInput, client: ClientInfo)` → `Promise<{ user: PublicUser; tokens: Tokens }>`**

- **Để làm gì:** `POST /api/auth/login`: đúng email + mật khẩu thì tạo phiên mới (mỗi lần login trên 1 thiết bị = 1 dòng `sessions` mới) và trả token.
- **Lỗi:** sai email **hoặc** sai mật khẩu → **cùng một lỗi** `401 INVALID_CREDENTIALS`.
- **Làm thế nào:**
  1. `const user = await usersRepo.findByEmail(input.email)`.
  2. `const ok = await verifyPassword(input.password, user?.password_hash ?? (await DUMMY_PASSWORD_HASH))`: có user thì so với hash thật, không có thì so với hash giả. Tức là **luôn băm 1 lần**.
  3. `!user || !ok` → `throw new UnauthorizedError("Invalid email or password", ErrorCode.INVALID_CREDENTIALS)`.
  4. `return { user: toPublicUser(user), tokens: await startSession(user, client) }`.
- **Vì sao báo cùng 1 lỗi và luôn băm?** Báo "email không tồn tại" riêng thì kẻ gian dò được email nào đã đăng ký. Không băm khi không có user thì email không tồn tại trả lời sau 1ms, email có thật sau 80ms: đo thời gian cũng dò được (_timing attack_).

<a id="p1-b2-13"></a>

### 2.13. `src/modules/auth/auth.routes.ts`: `authRouter(service)`

[→ Code mẫu](#p2-b2-auth-routes)

**File này để làm gì:** nối URL với service: nhận request, kiểm tra body bằng schema, gọi `AuthService`, trả JSON.

**`export const authRouter = (service: AuthService)` → `Router`**

- **Vì sao là hàm nhận `service`, không phải 1 biến `Router` dùng chung:** test truyền được service khác vào, và mỗi app tạo ra có router riêng.
- **Làm thế nào:** `const r = Router()`, thêm 2 route, cuối hàm `return r`.

| Route            | Handler                                                                                                     | Status |
| ---------------- | ----------------------------------------------------------------------------------------------------------- | ------ |
| `POST /register` | `res.status(201).json(await service.register(registerSchema.parse(req.body), clientInfo(req)))`             | `201`  |
| `POST /login`    | `res.json(await service.login(loginSchema.parse(req.body), clientInfo(req)))`                               | `200`  |

- Handler viết `async (req, res) => { ... }`. Không cần `try/catch`: Express 5 tự bắt lỗi của handler `async` (cả `ZodError` từ `parse` lẫn `ConflictError` từ service) và chuyển cho `errorHandler`.
- Đường dẫn ở đây chỉ là `/register`. App gắn router này ở `/api/auth` (2.15), nên URL đầy đủ là `/api/auth/register`.

<a id="p1-b2-14"></a>

### 2.14. `src/modules/me/me.service.ts` + `me.routes.ts`

→ Code mẫu: [`me.service.ts`](#p2-b2-me-service) · [`me.routes.ts`](#p2-b2-me-routes)

**Để làm gì:** `GET /api/me`: app mở lên gọi API này để biết ai đang đăng nhập và hiện tên, avatar. Bước 3, 4 thêm các API khác của "tài khoản của tôi" vào 2 file này.

**`export class MeService`**, method **`async getProfile(userId)` → `Promise<PublicUser>`**

- **Để làm gì:** lấy thông tin user đang đăng nhập (`userId` lấy từ access token).
- **Làm thế nào:**
  1. `const user = await usersRepo.findById(userId)`.
  2. Không có → `throw new NotFoundError("User not found", ErrorCode.USER_NOT_FOUND)`. Xảy ra khi access token còn hạn nhưng tài khoản đã bị xoá.
  3. `return toPublicUser(user)`.

**`export const meRouter = (service: MeService)` → `Router`**

- **Làm thế nào:**
  1. `const r = Router()`.
  2. `r.use(requireAuth)` ngay đầu: mọi route trong router này đều cần đăng nhập, khỏi gắn từng route.
  3. `r.get("/", async (req, res) => { res.json(await service.getProfile(currentAuth(req).userId)); })`.
  4. `return r`.

<a id="p1-b2-15"></a>

### 2.15. `src/app.ts`

[→ Code mẫu](#p2-b2-app)

**Để làm gì:** gắn 2 router mới vào app để các URL `/api/auth/...` và `/api/me` chạy được.

**Làm thế nào:** trong `createApp()`, sau `app.use(healthRouter)` và **trước** `app.use(notFoundHandler)`:

- `app.use("/api/auth", authRouter(new AuthService()))`
- `app.use("/api/me", meRouter(new MeService()))`

Đặt sau `notFoundHandler` thì mọi request đã bị trả 404 trước khi tới router.

**Cạm bẫy:**

- Quên chuyển email sang chữ thường → `An@x.com` và `an@x.com` thành 2 tài khoản.
- Trả `user` lấy thẳng từ DB → lộ `password_hash`. Luôn đi qua `toPublicUser`.
- Báo lỗi khác nhau cho "email không tồn tại" và "sai mật khẩu" → kẻ gian dò được danh sách email.
- `jwt.verify` không ghi `algorithms` → bị tấn công bằng `alg: none`.
- Log `req.body` của route login → mật khẩu nằm trong log. `redact` ở logger (1.3) đã che, nhưng tốt nhất đừng log body.

**Thử bằng tay** (`pnpm dev` đang chạy):

```bash
curl -X POST localhost:3000/api/auth/register -H "Content-Type: application/json" \
  -d '{"email":"an@example.com","password":"secret-123","name":"An"}'
# → 201, copy tokens.accessToken
curl localhost:3000/api/me -H "Authorization: Bearer <accessToken>"
# → 200, thông tin của An
```

<a id="p1-b2-test"></a>

**Test (`tests/helpers.ts` + `tests/auth.test.ts`):**

→ Code mẫu: [`tests/helpers.ts`](#p2-b2-test-helpers) · [`tests/auth.test.ts`](#p2-b2-test-auth)

**`tests/helpers.ts`**: hàm dùng chung cho mọi file test.

- **`export const resetDb = async ()`**: xoá sạch dữ liệu giữa các test để test này không ảnh hưởng test kia. `await pool.query("TRUNCATE users CASCADE")`: `CASCADE` xoá luôn bảng con (`sessions`).
- **`export const registerUser = async (app, overrides = {})`**: đăng ký nhanh 1 user cho các test cần "đã có tài khoản".
  - Body mặc định: email tự tăng theo biến đếm ngoài hàm (`user1@example.com`, `user2@example.com`...), `password: "secret-123"`, `name: "An"`; `overrides` ghi đè field nào thì dùng field đó.
  - `request(app).post("/api/auth/register").send(body)`. Status khác `201` → `throw` kèm body lỗi (để biết vì sao hỏng).
  - Trả `{ ...body, user, tokens, bearer }`, với `bearer` = `` `Bearer ${tokens.accessToken}` `` để gắn thẳng vào header.

**`tests/auth.test.ts`**: đầu file `const app = createApp()`, `beforeAll(() => migrate())`, `beforeEach(() => resetDb())`, `afterAll(() => pool.end())`.

| Ca test                                                                 | Mong đợi                                                                                                        |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Register `An@Example.com`, name `"  An  "`                              | `201`; `user.email = "an@example.com"`, `name = "An"`; không có `password_hash`; refresh token khớp `/^[0-9a-f-]{36}\.[\w-]{43}$/`; `expiresIn = 900` |
| Register rồi `SELECT password_hash FROM users`                          | Bắt đầu bằng `scrypt:`                                                                                          |
| Register 2 lần, email khác hoa thường                                   | Lần 2: `409 EMAIL_TAKEN`                                                                                        |
| Mật khẩu `"123"`                                                        | `422`, `details[0].path = "password"`                                                                           |
| Register rồi login đúng                                                 | `200`, cùng `user.id`; bảng `sessions` có **2** dòng                                                            |
| Login sai mật khẩu và login email không tồn tại                         | Cả 2 `401`, **body giống hệt nhau**                                                                             |
| `GET /me` có token / không token                                        | `200` / `401`                                                                                                   |
| Token ký bằng secret khác, đã hết hạn (`expiresIn: -1`), `alg: none`, chuỗi `"rac"` | `401 INVALID_TOKEN`                                                                                 |
| Xoá user trong DB rồi `GET /me`                                         | `404`                                                                                                           |

<a id="p1-b3"></a>

## Bước 3. Refresh xoay vòng, logout, quản lý thiết bị

**Mục tiêu:**

- `POST /api/auth/refresh { refreshToken }` → `200 { tokens }` với cặp token mới. Refresh token cũ không dùng được nữa.
- Gửi lại refresh token cũ (đã đổi rồi) → `401 REFRESH_TOKEN_REUSED` và **cả phiên bị thu hồi**.
- `POST /api/auth/logout { refreshToken }` → `204`.
- Màn "Thiết bị đang đăng nhập" trong app:
  - `GET /api/me/sessions`: liệt kê thiết bị.
  - `DELETE /api/me/sessions/:id`: đăng xuất 1 thiết bị.
  - `DELETE /api/me/sessions`: đăng xuất mọi thiết bị khác.

**Nhắc lại từ bước 2:** mỗi lần đăng nhập tạo 1 dòng trong bảng `sessions` (1 dòng = 1 thiết bị). Client nhận:

- `accessToken`: JWT sống 15 phút, gửi kèm mọi request.
- `refreshToken`: chuỗi `"<sessionId>.<secret>"`. DB chỉ lưu `sha256(secret)` ở cột `token_hash`.

Access token hết hạn sau 15 phút → API trả `401 INVALID_TOKEN` → client gọi `POST /api/auth/refresh` với refresh token để lấy cặp token mới, không bắt người dùng đăng nhập lại.

**Refresh xoay vòng (rotation) là gì?** Mỗi lần refresh, server sinh **secret mới** (`secret_1` → `secret_2` → `secret_3`), ghi đè cột `token_hash` trong DB (`sha256(secret_1)` → `sha256(secret_2)`) và trả cặp token mới. Refresh token cũ hết dùng được ngay. Nhờ đó phát hiện được token bị trộm:

```
Đăng nhập:  DB giữ phiên S1, token_hash = sha256(secret_1)
            Client nhận AT1 (15p) + RT1 = "S1.secret_1" (30 ngày)

Refresh 1:  Client gửi RT1 ("S1.secret_1") → khớp sha256(secret_1)
            → DB đổi token_hash = sha256(secret_2)
            → Client nhận AT2 + RT2 = "S1.secret_2"   (RT1 chết ngay)

Refresh 2:  Client gửi RT2 ("S1.secret_2") → khớp sha256(secret_2)
            → DB đổi token_hash = sha256(secret_3)
            → Client nhận AT3 + RT3 = "S1.secret_3"   (RT2 chết ngay)

Kẻ gian trộm được RT2 ("S1.secret_2") và dùng SAU khi chủ đã refresh 2:
            gửi "S1.secret_2" → token_hash hiện tại là sha256(secret_3), KHÔNG khớp
            → phiên S1 còn sống mà hash sai = token cũ bị dùng lại
            → THU HỒI phiên S1. Cả kẻ gian lẫn chủ đều bị đăng xuất, chủ đăng nhập lại.
```

Kẻ gian refresh trước thì ngược lại: chủ gửi `RT2 ("S1.secret_2")` bị lệch hash, phiên `S1` cũng bị thu hồi. Ai đi trước thì token bị lộ cũng chỉ sống tới lần refresh kế tiếp của người còn lại.

**Luồng `POST /api/auth/refresh`:**

```
refreshSession("S1.secret_1")
  parseRefreshToken ── sai dạng ──→ 401 INVALID_REFRESH_TOKEN
        │
        ▼
  sessionsRepo.rotate: UPDATE sessions SET token_hash = sha256(secret_2), last_used_at, expires_at = now()+30d
                        WHERE id = S1 AND token_hash = sha256(secret_1) AND chưa thu hồi AND chưa hết hạn
                        RETURNING ..., role của user
        │
        ├─ có dòng → ký AT2 mới (role MỚI NHẤT từ DB) → trả AT2 + RT2 ("S1.secret_2")
        └─ không có dòng → sessionsRepo.findById(S1)
               ├─ phiên còn sống → token cũ bị dùng lại → revoke(S1) → 401 REFRESH_TOKEN_REUSED
               └─ không có / đã thu hồi / hết hạn → 401 INVALID_REFRESH_TOKEN
```

<a id="p1-b3-errors"></a>

**`src/errors.ts`:** thêm 3 mã vào `ErrorCode`: `INVALID_REFRESH_TOKEN` (refresh token sai / hết hạn / phiên đã thu hồi), `REFRESH_TOKEN_REUSED` (token cũ bị dùng lại), `SESSION_NOT_FOUND` (thu hồi thiết bị không có). Ví dụ `INVALID_REFRESH_TOKEN = "INVALID_REFRESH_TOKEN",`. [→ Code mẫu](#p2-b3-errors)

<a id="p1-b3-1"></a>

### 3.1. `src/modules/auth/sessions.repo.ts`: thêm hàm

[→ Code mẫu](#p2-b3-sessions-repo)

**File này để làm gì:** mọi câu SQL đọc/sửa bảng `sessions`. Bước 2 đã có `create` (lúc đăng nhập). Bước này thêm 5 hàm vào object `sessionsRepo` cho refresh, logout và màn "Thiết bị đang đăng nhập":

```
POST /auth/refresh       → rotate, (lỗi thì) findById + revoke
POST /auth/logout        → findById + revoke
GET  /me/sessions        → listActive
DELETE /me/sessions/:id  → revoke(id, userId)
DELETE /me/sessions      → revokeAllForUser(userId, phiên đang dùng)
```

Các hàm mới chạy thẳng trên `pool`. Chỉ `revokeAllForUser` nhận thêm `db = pool`, vì bước 4 (đổi mật khẩu) gọi nó trong transaction.

**Mẹo SQL cho tham số không bắt buộc** (dùng ở `revoke`, `revokeAllForUser`): không có giá trị thì truyền `null` (`userId ?? null`), và viết điều kiện `($2::uuid IS NULL OR user_id = $2)`: tham số là `null` thì điều kiện luôn đúng (bỏ qua lọc). Phải ép kiểu `::uuid` vì Postgres không đoán được kiểu của `NULL`.

**`findById(id)` → `SessionRow` hoặc `undefined`**

- **Để làm gì:** lấy 1 phiên theo id (phần `S1` trong refresh token `"S1.secret_1"`). Dùng khi `rotate` thất bại (để biết token bị dùng lại hay chỉ là token hỏng) và khi logout (để so hash trước khi thu hồi).
- **Làm thế nào:** `SELECT * FROM sessions WHERE id = $1`, trả `rows[0]`.

**`rotate({ id, oldHash, newHash, ip?, ttlDays })` → `SessionRow & { role: Role }` hoặc `undefined`**

- **Để làm gì:** trái tim của `POST /auth/refresh`. Client gửi `RT1 ("S1.secret_1")` → nếu `token_hash` của phiên `S1` đúng bằng `sha256(secret_1)` thì đổi thành `sha256(secret_2)` (secret mới), đồng thời trả `role` hiện tại của user để ký `AT2` mới. Không khớp → `undefined`.
- **Làm thế nào:** 1 câu `UPDATE ... FROM users` (join bảng `users` để lấy `role`):

  ```sql
  UPDATE sessions s
     SET token_hash = $3, last_used_at = now(), ip = COALESCE($4, s.ip),
         expires_at = now() + make_interval(days => $5)
    FROM users u
   WHERE s.id = $1 AND s.token_hash = $2 AND u.id = s.user_id
     AND s.revoked_at IS NULL AND s.expires_at > now()
  RETURNING s.*, u.role
  ```

  Tham số: `[id, oldHash, newHash, ip ?? null, ttlDays]`. `COALESCE($4, s.ip)`: không có ip mới thì giữ ip cũ. Trả `rows[0]`.
- **Vì sao phải là 1 câu `UPDATE ... WHERE token_hash = cũ`, không `SELECT` rồi `UPDATE`:** đây là kiểu _compare-and-swap_ ("so rồi đổi" trong 1 bước). Nếu tách 2 câu, 2 request cùng gửi `"S1.secret_1"` chạy song song (_race condition_: 2 việc chạy chen nhau) sẽ cùng `SELECT` thấy khớp và cùng nhận token mới. Với 1 câu `UPDATE`, request thứ 2 thấy hash đã đổi → không có dòng nào.
- **Vì sao dời `expires_at` thêm 30 ngày mỗi lần refresh** (_sliding expiration_): ai mở app thường xuyên thì không bao giờ bị đăng xuất; 30 ngày không mở app thì phải đăng nhập lại.

**`revoke(id, userId?)` → `boolean`**

- **Để làm gì:** đăng xuất 1 thiết bị: đặt `revoked_at` cho phiên `id`. Dùng ở 3 chỗ: phát hiện token bị dùng lại, logout, và user bấm "đăng xuất thiết bị này" ở màn danh sách thiết bị. Ở chỗ cuối phải truyền `userId` để user A không đăng xuất được thiết bị của user B. Trả `true` khi thu hồi được đúng 1 phiên.
- **Làm thế nào:**

  ```sql
  UPDATE sessions SET revoked_at = now()
   WHERE id = $1 AND ($2::uuid IS NULL OR user_id = $2) AND revoked_at IS NULL
  ```

  Tham số `[id, userId ?? null]`. Trả `rowCount === 1`.

**`revokeAllForUser(userId, exceptId?, db = pool)` → `number`**

- **Để làm gì:** đăng xuất mọi thiết bị của user, **trừ** thiết bị `exceptId` (thiết bị đang dùng). Dùng khi user bấm "đăng xuất mọi thiết bị khác", và ở bước 4–5 khi đổi / đặt lại mật khẩu. Trả số phiên bị thu hồi.
- **Làm thế nào:**

  ```sql
  UPDATE sessions SET revoked_at = now()
   WHERE user_id = $1 AND revoked_at IS NULL AND ($2::uuid IS NULL OR id <> $2)
  ```

  Chạy bằng `db.query`, tham số `[userId, exceptId ?? null]`. Trả `rowCount ?? 0` (`rowCount` có thể là `null`).

**`listActive(userId)` → `SessionRow[]`**

- **Để làm gì:** dữ liệu cho màn "Thiết bị đang đăng nhập": các phiên còn dùng được của user, thiết bị mới dùng gần nhất lên đầu.
- **Làm thế nào:**

  ```sql
  SELECT * FROM sessions
   WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
   ORDER BY last_used_at DESC
  ```

<a id="p1-b3-2"></a>

### 3.2. `src/modules/auth/session.service.ts`: thêm `refreshSession`, `endSession`

[→ Code mẫu](#p2-b3-session-service)

**File này để làm gì:** bước 2 có `startSession` (tạo phiên khi đăng nhập). Bước này thêm 2 hàm cho 2 route `POST /auth/refresh` và `POST /auth/logout`. Import thêm `logger` từ `@/config/logger`, và `parseRefreshToken` từ `./tokens`.

- `const invalidRefresh = () => new UnauthorizedError("Invalid or expired refresh token", ErrorCode.INVALID_REFRESH_TOKEN)`: hàm tạo lỗi, vì `refreshSession` ném lỗi này ở 2 chỗ. Viết thành hàm (không phải 1 biến lỗi dùng chung) để mỗi lần ném là 1 lỗi mới, stack trace đúng chỗ.

**`export const refreshSession = async (refreshToken, client)` → `Tokens`**

- **Để làm gì:** client gửi `POST /api/auth/refresh { refreshToken: "S1.secret_1" }` khi `AT1` hết hạn. Hàm này đổi `RT1 ("S1.secret_1")` lấy cặp token mới `{ accessToken: AT2, refreshToken: "S1.secret_2", expiresIn }`. Token `RT1` chết ngay. Nếu ai đó gửi lại `"S1.secret_1"` sau này thì thu hồi cả phiên `S1` (xem sơ đồ đầu bước).
- **Lỗi:** sai dạng / không có phiên / phiên đã thu hồi / hết hạn → `401 INVALID_REFRESH_TOKEN`; token cũ bị dùng lại → `401 REFRESH_TOKEN_REUSED`.
- **Làm thế nào:**
  1. `const parsed = parseRefreshToken(refreshToken)`. Ra `null` → `throw invalidRefresh()`.
  2. `const secret = newRefreshSecret()`: secret mới.
  3. Gọi:

     ```ts
     const rotated = await sessionsRepo.rotate({
       id: parsed.sessionId,
       oldHash: sha256(parsed.secret),
       newHash: sha256(secret),
       ip: client.ip,
       ttlDays: env.REFRESH_TOKEN_TTL_DAYS,
     });
     ```

  4. `rotated` là `undefined` → tìm hiểu vì sao:
     - `const session = await sessionsRepo.findById(parsed.sessionId)`.
     - Phiên **còn sống** = `session && !session.revoked_at && session.expires_at > new Date()`. Còn sống mà hash không khớp nghĩa là token này đã bị đổi trước đó, giờ có người gửi lại → bị trộm:
       - `await sessionsRepo.revoke(session.id)` (không truyền `userId`).
       - `logger.warn({ sessionId: session.id, userId: session.user_id }, "Refresh token reuse detected")`.
       - `throw new UnauthorizedError("Refresh token reuse detected", ErrorCode.REFRESH_TOKEN_REUSED)`.
     - Còn lại (không có phiên / đã thu hồi / hết hạn) → `throw invalidRefresh()`.
  5. Thành công → trả:

     ```ts
     return {
       accessToken: signAccessToken({ userId: rotated.user_id, sessionId: rotated.id, role: rotated.role }),
       refreshToken: formatRefreshToken(rotated.id, secret),
       expiresIn: accessTtlSeconds(),
     };
     ```

- **Vì sao ký bằng `rotated.role` (lấy từ DB), không lấy role trong access token cũ:** admin hạ quyền 1 user thì user đó mất quyền ở lần refresh tới. Lấy role cũ thì người đó giữ quyền admin mãi.

**`export const endSession = async (refreshToken)` → `void`**

- **Để làm gì:** user bấm "Đăng xuất" → client gửi `POST /api/auth/logout { refreshToken }` → thu hồi phiên của thiết bị đó. **Không bao giờ ném lỗi**: gửi token rác hay token đã thu hồi vẫn coi là đăng xuất thành công (_idempotent_: gọi 1 lần hay nhiều lần kết quả như nhau), để client luôn xoá token và về màn đăng nhập được.
- **Làm thế nào:**
  1. `const parsed = parseRefreshToken(refreshToken)`. Ra `null` → `return`.
  2. `const session = await sessionsRepo.findById(parsed.sessionId)`.
  3. `if (session && session.token_hash === sha256(parsed.secret))` → `await sessionsRepo.revoke(session.id)`.
- **Vì sao phải so hash:** `sessionId` có thể bị lộ (nằm trong log chẳng hạn). Chỉ biết `sessionId` mà không có secret thì không được phép đăng xuất người khác.

<a id="p1-b3-3"></a>

### 3.3. `auth.schema.ts` + `auth.routes.ts`

→ Code mẫu: [`auth.schema.ts`](#p2-b3-auth-schema) · [`auth.routes.ts`](#p2-b3-auth-routes)

**`auth.schema.ts`**: thêm

- `export const refreshSchema = z.object({ refreshToken: z.string().min(1).max(200) })`.
- **Để làm gì:** kiểm tra body của cả `POST /refresh` lẫn `POST /logout`. Body hợp lệ: `{ "refreshToken": "0b6f...-uuid.Xk3...43 ký tự" }`. Thiếu `refreshToken`, không phải chuỗi, hoặc dài quá 200 ký tự → `parse` ném lỗi Zod → `errorHandler` trả `422 VALIDATION_ERROR`, `details: [{ path: "refreshToken", message: "..." }]`. Giới hạn 200 để không ai gửi chuỗi vài MB vào.

**`auth.routes.ts`**: trong `authRouter`, thêm 2 route. Cả 2 gọi thẳng `refreshSession`, `endSession` ở 3.2, **không** qua `service` (`AuthService`) như `/register`, `/login`. Import thêm:

```ts
import { refreshSchema } from "./auth.schema";
import { endSession, refreshSession } from "./session.service";
```

| Route           | Handler                                                                                                                          | Trả về             |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| `POST /refresh` | `const { refreshToken } = refreshSchema.parse(req.body)` → `res.json({ tokens: await refreshSession(refreshToken, clientInfo(req)) })` | `200 { tokens }`   |
| `POST /logout`  | `await endSession(refreshSchema.parse(req.body).refreshToken)` → `res.status(204).end()`                                          | `204`, không body  |

- `/logout` **không gắn `requireAuth`** (không cần access token): lúc người dùng bấm đăng xuất, access token có thể đã hết hạn. Chỉ cần refresh token trong body.

<a id="p1-b3-4"></a>

### 3.4. `me.service.ts` + `me.routes.ts`: quản lý thiết bị

→ Code mẫu: [`me.service.ts`](#p2-b3-me-service) · [`me.routes.ts`](#p2-b3-me-routes)

**Để làm gì:** màn "Thiết bị đang đăng nhập" trong app, kiểu như Facebook / Google:

```
iPhone · Safari        12/06 · 113.x.x.x   (thiết bị này)
Windows · Chrome       10/06 · 14.x.x.x    [Đăng xuất]
                                         [Đăng xuất mọi thiết bị khác]
```

#### `src/modules/me/me.service.ts`: thêm 3 hàm vào `class MeService`

Import thêm `sessionsRepo` từ `@/modules/auth/sessions.repo`.

**`listSessions(userId, currentSessionId)` → mảng `{ id, userAgent, ip, createdAt, lastUsedAt, current }`**

- **Để làm gì:** dữ liệu cho danh sách trên. `current: true` đánh dấu dòng "(thiết bị này)", để app không hiện nút "Đăng xuất" cho chính nó. `currentSessionId` = `sessionId` trong access token của request đang gọi.
- **Làm thế nào:** `sessionsRepo.listActive(userId)` rồi `map` mỗi dòng `s`:

  ```ts
  ({ id: s.id, userAgent: s.user_agent, ip: s.ip, createdAt: s.created_at,
     lastUsedAt: s.last_used_at, current: s.id === currentSessionId })
  ```

- **Không** trả `token_hash`, `user_id`, `expires_at`, `revoked_at` ra ngoài.

**`revokeSession(userId, sessionId)` → `void`**

- **Để làm gì:** user bấm "Đăng xuất" cạnh 1 thiết bị → `DELETE /api/me/sessions/<id thiết bị đó>`. `sessionId` ở đây là **id lấy từ URL**, không phải phiên đang gọi.
- **Lỗi:** không có phiên / đã thu hồi / thuộc user khác → `404 SESSION_NOT_FOUND`.
- **Làm thế nào:** `if (!(await sessionsRepo.revoke(sessionId, userId))) throw new NotFoundError("Session not found", ErrorCode.SESSION_NOT_FOUND)`. **Bắt buộc truyền `userId`**, không thì user A đăng xuất được thiết bị của user B.

**`revokeOtherSessions(userId, currentSessionId)` → `{ revoked: number }`**

- **Để làm gì:** user bấm "Đăng xuất mọi thiết bị khác" (ví dụ nghi bị lộ tài khoản). Giữ lại thiết bị đang dùng.
- **Làm thế nào:** `return { revoked: await sessionsRepo.revokeAllForUser(userId, currentSessionId) }`.

#### `src/modules/me/me.routes.ts`: thêm 3 route

- Đầu file (ngoài hàm `meRouter`), import `z` từ `zod` rồi khai báo `const idParam = z.object({ id: z.uuid() })`: kiểm tra `:id` trên URL phải là UUID.
- Router đã gắn `requireAuth` ở bước 2, nên `currentAuth(req)` có sẵn `{ userId, sessionId }`, với `sessionId` = phiên của thiết bị đang gọi.

| Route                  | Handler                                                                                                    | Trả về                       |
| ---------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------- |
| `GET /sessions`        | `const { userId, sessionId } = currentAuth(req)` → `res.json({ items: await service.listSessions(userId, sessionId) })` | `200 { items: [...] }`       |
| `DELETE /sessions/:id` | `await service.revokeSession(currentAuth(req).userId, idParam.parse(req.params).id)` → `res.status(204).end()` | `204`, không body            |
| `DELETE /sessions`     | `const { userId, sessionId } = currentAuth(req)` → `res.json(await service.revokeOtherSessions(userId, sessionId))` | `200 { revoked: <số phiên> }` |

- **Phải parse `:id` bằng `idParam`.** Không parse thì `/sessions/abc` đưa `"abc"` thẳng vào SQL, Postgres báo lỗi kiểu `uuid` → `500`. Có parse thì trả `422`.

**Phía client, phải làm đúng (không thì người dùng bị đăng xuất vô cớ):**

- **Chỉ 1 request refresh chạy tại một thời điểm.** App bắn 5 API cùng lúc, cả 5 nhận `401 INVALID_TOKEN` và cùng gọi refresh với **cùng 1 refresh token**. Request đầu đổi token thành công, request thứ 2 trở đi bị coi là dùng lại token → phiên bị thu hồi. Client phải để 5 request chờ chung 1 Promise refresh (_single-flight_), giống kỹ thuật ở bước 5 của guide giá vàng.
- Refresh xong phải **lưu refresh token mới ngay**, trước khi làm việc khác.

**Cạm bẫy:**

- `SELECT` rồi `UPDATE` thay vì 1 câu `UPDATE ... WHERE token_hash` → 2 request cùng token đều refresh được (xem `rotate` ở 3.1).
- Ký access token mới bằng `role` trong access token cũ → admin bị hạ quyền vẫn giữ quyền mãi. Luôn dùng `role` mà `rotate` trả về.
- `DELETE /sessions/:id` không lọc `user_id` → user A đăng xuất được thiết bị của user B.

<a id="p1-b3-test"></a>

**Test (`tests/sessions.test.ts`):**

→ Code mẫu: [`tests/sessions.test.ts`](#p2-b3-test-sessions)

Viết helper `refresh(refreshToken)` = `request(app).post("/api/auth/refresh").send({ refreshToken })`. Mỗi ca bắt đầu bằng `registerUser(app)` (helper bước 2).

| Ca                                                                 | Mong đợi                                                                                   |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| Refresh bằng token vừa đăng ký                                     | `200`; refresh token mới khác cũ nhưng **cùng `sessionId`** (phần trước dấu chấm); access token mới gọi `/me` được |
| Refresh 1 lần, rồi gửi lại token cũ                                | `401 REFRESH_TOKEN_REUSED`; sau đó token mới cũng `401` (phiên đã bị thu hồi)              |
| 2 refresh cùng lúc bằng 1 token (`Promise.all`)                    | status sắp xếp lại là `[200, 401]`                                                         |
| Sửa `expires_at` trong DB thành quá khứ rồi refresh                | `401 INVALID_REFRESH_TOKEN`                                                                 |
| Token rác: `abc`, `not-a-uuid.x`, UUID toàn số 0 + `.x`            | `401`                                                                                      |
| Đổi `role` trong DB thành `admin` rồi refresh                      | payload JWT mới có `role: "admin"`                                                         |
| Logout                                                             | `204`; refresh bằng token đó → `401`. Logout bằng token rác → vẫn `204`                    |
| Đăng nhập thêm 1 lần với header `User-Agent: iPhone`, rồi `GET /me/sessions`    | 2 phiên, đúng 1 phiên `current: true`, `userAgent` đúng                                    |
| `DELETE /me/sessions/<id thiết bị kia>`                            | refresh token của thiết bị kia chết, thiết bị này vẫn refresh được                         |
| User A `DELETE /me/sessions/<id phiên của B>`                      | `404`, phiên của B vẫn sống                                                                |
| `DELETE /me/sessions` khi có 2 thiết bị                            | `{ revoked: 1 }`, thiết bị hiện tại vẫn refresh được                                       |

<a id="p1-b4"></a>

## Bước 4. Sửa profile, đổi mật khẩu, xoá tài khoản

**Mục tiêu:** 3 API cho màn "Tài khoản của tôi". Cả 3 đều cần header `Authorization: Bearer <accessToken>`.

| Route                  | User làm gì trên app                       | Body ví dụ                                                  | Thành công                      |
| ---------------------- | ------------------------------------------ | ----------------------------------------------------------- | ------------------------------- |
| `PATCH /api/me`        | Sửa tên hoặc đổi / xoá ảnh đại diện        | `{ "name": "Bình" }` hoặc `{ "avatarUrl": null }`           | `200` + profile mới             |
| `PUT /api/me/password` | Đổi mật khẩu (phải nhập mật khẩu hiện tại) | `{ "currentPassword": "secret-123", "newPassword": "new-secret-456" }` | `204`, thiết bị khác bị đăng xuất |
| `DELETE /api/me`       | Xoá tài khoản (phải nhập lại mật khẩu)     | `{ "password": "secret-123" }`                              | `204`, user + mọi phiên bị xoá  |

**Luồng 1 request (ví dụ đổi mật khẩu):**

```
PUT /api/me/password
  → requireAuth (đã gắn cho cả meRouter ở bước 2): đọc access token → req.auth = { userId, sessionId }
  → changePasswordSchema.parse(req.body)          sai dạng → 422
  → service.changePassword(userId, sessionId, input)
       getUser → verifyPassword(mật khẩu hiện tại) sai → 401 WRONG_PASSWORD
       hashPassword(mật khẩu mới)
       transaction: usersRepo.updatePassword + sessionsRepo.revokeAllForUser (trừ thiết bị này)
  → 204
```

<a id="p1-b4-errors"></a>

**`src/errors.ts`:** thêm mã `WRONG_PASSWORD` vào `ErrorCode` (`WRONG_PASSWORD = "WRONG_PASSWORD",`): nhập sai mật khẩu hiện tại khi đổi mật khẩu / xoá tài khoản. [→ Code mẫu](#p2-b4-errors)

<a id="p1-b4-1"></a>

### 4.1. `src/modules/users/users.repo.ts`: thêm 3 hàm vào `usersRepo`

[→ Code mẫu](#p2-b4-users-repo)

**File này để làm gì:** (đã có từ bước 2) chứa mọi câu SQL đọc/ghi bảng `users`. Bước này thêm 3 hàm cho 3 API ở trên. Thêm vào trong object `usersRepo`, cạnh `findById`, `findByEmail`, `create`.

**`updateProfile(id, input)` → `UserRow` hoặc `undefined`**

- **Để làm gì:** user gửi `PATCH /api/me { "name": "Bình" }` → đổi tên trong DB, trả về dòng user sau khi sửa để API trả profile mới cho app hiển thị. Trả `undefined` khi không có user `id` đó (token còn hạn nhưng tài khoản đã bị xoá).
- **Nhận:** `input: { name?: string; avatarUrl?: string | null }`. Khai báo `avatarUrl` phải có cả `null`: `null` nghĩa là "xoá ảnh" (schema 4.2 cho phép `null`, thiếu `| null` thì TS báo lỗi khi service truyền input vào).
- **Yêu cầu khó:** chỉ sửa field **được gửi**. Gửi mỗi `name` thì `avatar_url` phải giữ nguyên, không được thành `NULL`.
- **Làm thế nào:** 1 câu `UPDATE ... RETURNING *`, chạy trên `pool`, 4 tham số:

  | Tham số | Giá trị truyền vào                | Dùng trong SQL                                                      |
  | ------- | --------------------------------- | ------------------------------------------------------------------- |
  | `$1`    | `id`                              | `WHERE id = $1`                                                     |
  | `$2`    | `input.name ?? null`              | `name = COALESCE($2, name)`                                         |
  | `$3`    | `input.avatarUrl !== undefined`   | `avatar_url = CASE WHEN $3::boolean THEN $4 ELSE avatar_url END`    |
  | `$4`    | `input.avatarUrl ?? null`         | giá trị mới của `avatar_url` (có thể là `NULL` = xoá ảnh)           |

  Thêm `updated_at = now()`. Trả `rows[0]` (không có dòng nào thì là `undefined`).
- **Vì sao `name` dùng `COALESCE` được còn `avatarUrl` thì không:** `COALESCE($2, name)` nghĩa là "`$2` khác `NULL` thì lấy `$2`, không thì giữ `name` cũ". Với `name`, không gửi = `NULL` = giữ nguyên, ổn. Với `avatarUrl` thì `NULL` có 2 nghĩa: "không gửi" (giữ ảnh) và "gửi `null`" (xoá ảnh). `COALESCE` không phân biệt được, nên truyền thêm `$3` = "có gửi `avatarUrl` không".

**`updatePassword(id, passwordHash, db = pool)` → `void`**

- **Để làm gì:** ghi hash mật khẩu mới vào DB khi user đổi mật khẩu (`PUT /api/me/password`). Bước 5 dùng lại cho "quên mật khẩu".
- **Làm thế nào:** `UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1`, chạy trên `db`.
- **Vì sao nhận `db`:** service gọi hàm này **trong transaction** (cùng lúc đăng xuất thiết bị khác), nên phải truyền `tx` vào thay cho `pool`. Xem `withTransaction` ở 1.7.

**`delete(id)` → `void`**

- **Để làm gì:** xoá hẳn tài khoản khi user bấm "Xoá tài khoản" (`DELETE /api/me`).
- **Làm thế nào:** `DELETE FROM users WHERE id = $1`, chạy trên `pool`. Không cần xoá `sessions` bằng tay: cột `sessions.user_id` khai báo `ON DELETE CASCADE` (2.3) nên Postgres tự xoá mọi phiên của user đó.

<a id="p1-b4-2"></a>

### 4.2. `src/modules/me/me.schema.ts`

[→ Code mẫu](#p2-b4-me-schema)

**File này để làm gì:** file mới, chứa schema zod kiểm tra body của 3 API ở bước này. Nhắc lại: schema zod là "bộ kiểm tra" body. Route gọi `schema.parse(req.body)`: body đúng thì trả object đã đúng kiểu, sai thì ném `ZodError` → `errorHandler` (1.5) trả `422 VALIDATION_ERROR` kèm `details` chỉ ra field nào sai.

Import `z` từ `zod`, `passwordSchema` từ `@/modules/auth/auth.schema` (2.11).

**`export const updateProfileSchema`**: body của `PATCH /api/me`.

- Body hợp lệ: `{ "name": "Bình" }`, `{ "avatarUrl": "https://cdn.example.com/a.png" }`, `{ "avatarUrl": null }` (xoá ảnh), hoặc gửi cả 2.
- **Làm thế nào:** `z.object({ name, avatarUrl }).refine(...)`:
  - `name`: `z.string().trim().min(1).max(100).optional()`. `.optional()` = được phép không gửi.
  - `avatarUrl`: `z.url({ protocol: /^https?$/ }).max(500).nullable().optional()`. `.nullable()` = được gửi `null`.
  - `.refine((v) => v.name !== undefined || v.avatarUrl !== undefined, { message: "Provide at least one field" })`: `refine` là thêm 1 điều kiện tự viết. Ở đây bắt phải gửi ít nhất 1 field, body `{}` → 422.
- **Vì sao chỉ nhận `http`/`https`:** web sẽ render `<img src={avatarUrl}>` hoặc `<a href={avatarUrl}>`. Nếu cho lưu `javascript:alert(1)` thì ai bấm vào là chạy code của kẻ gian (XSS).

**`export const changePasswordSchema`**: body của `PUT /api/me/password`.

- Body hợp lệ: `{ "currentPassword": "secret-123", "newPassword": "new-secret-456" }`.
- **Làm thế nào:** `z.object({ currentPassword: z.string().min(1).max(128), newPassword: passwordSchema }).refine(...)`:
  - `newPassword` dùng lại `passwordSchema` (8–128 ký tự) để quy tắc mật khẩu giống lúc đăng ký.
  - `currentPassword` chỉ cần 1–128 ký tự (mật khẩu cũ có thể đặt từ hồi quy tắc khác).
  - `.refine((v) => v.newPassword !== v.currentPassword, { path: ["newPassword"], message: "New password must be different from the current one" })`. `path` để lỗi gắn vào field `newPassword` trong `details`, app biết hiện lỗi dưới ô nào.

**`export const deleteAccountSchema`**: body của `DELETE /api/me`.

- Body hợp lệ: `{ "password": "secret-123" }`.
- **Làm thế nào:** `z.object({ password: z.string().min(1).max(128) })`.

**Type của input** (service dùng để khai báo tham số):

- `export type UpdateProfileInput = z.infer<typeof updateProfileSchema>`
- `export type ChangePasswordInput = z.infer<typeof changePasswordSchema>`
- `export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>`

`z.infer` suy ra kiểu TS từ schema, khỏi khai báo interface lần nữa. Ví dụ `UpdateProfileInput` = `{ name?: string; avatarUrl?: string | null }`.

<a id="p1-b4-3"></a>

### 4.3. `src/modules/me/me.service.ts`: thêm vào `class MeService`

[→ Code mẫu](#p2-b4-me-service)

**File này để làm gì:** (đã có từ bước 2–3) logic nghiệp vụ của các API `/api/me`. Route chỉ parse body rồi gọi hàm ở đây. Bước này thêm 1 hàm private và 3 hàm cho 3 API.

Import thêm: `withTransaction` (`@/db/pool`), `UnauthorizedError` (`@/errors`), `hashPassword`, `verifyPassword` (`@/lib/password`), type `UserRow` (`@/modules/users/users.repo`), và 3 type input từ `./me.schema`.

**`private getUser = async (userId)` → `UserRow`**

- **Để làm gì:** `getProfile`, `changePassword`, `deleteAccount` đều phải "lấy user từ DB, không có thì báo 404". Viết 1 lần ở đây. Trả dòng đầy đủ **có** `password_hash` (để `verifyPassword`), nên là `private`: chỉ dùng trong class, không bao giờ trả thẳng ra API.
- **Làm thế nào:**
  1. `const user = await usersRepo.findById(userId)`.
  2. Không có → `throw new NotFoundError("User not found", ErrorCode.USER_NOT_FOUND)`. Trường hợp này xảy ra khi access token còn hạn nhưng tài khoản đã bị xoá.
  3. Trả `user`.

**`getProfile(userId)`** (sửa): đổi thân hàm thành `return toPublicUser(await this.getUser(userId))`.

**`updateProfile(userId, input)` → `PublicUser`**

- **Để làm gì:** xử lý `PATCH /api/me`: sửa tên / ảnh rồi trả profile mới để app cập nhật màn hình.
- **Làm thế nào:**
  1. `const user = await usersRepo.updateProfile(userId, input)`. **Không** gọi `getUser` trước.
  2. `user` là `undefined` → `throw new NotFoundError("User not found", ErrorCode.USER_NOT_FOUND)`.
  3. `return toPublicUser(user)`.
- **Vì sao không `getUser` trước:** `UPDATE ... RETURNING *` vừa sửa vừa trả dòng mới, không có dòng = không có user. Gọi `findById` trước là tốn thêm 1 query mà vẫn không chắc (user có thể bị xoá ngay giữa 2 query).

**`changePassword(userId, currentSessionId, input)` → `void`**

- **Để làm gì:** xử lý `PUT /api/me/password`. User nhập mật khẩu hiện tại + mật khẩu mới. Đổi xong thì mọi thiết bị **khác** bị đăng xuất, thiết bị đang dùng vẫn ở lại.
- **Nhận:** `currentSessionId` = id phiên của thiết bị đang gọi API (route lấy từ access token), để biết phiên nào được giữ lại.
- **Làm thế nào:**
  1. `const user = await this.getUser(userId)`.
  2. `await verifyPassword(input.currentPassword, user.password_hash)` ra `false` → `throw new UnauthorizedError("Current password is incorrect", ErrorCode.WRONG_PASSWORD)`.
  3. `const hash = await hashPassword(input.newPassword)`. Làm **trước** khi mở transaction: scrypt mất ~80ms, không nên giữ transaction mở lâu như vậy.
  4. `await withTransaction(async (tx) => { ... })`, bên trong:
     - `await usersRepo.updatePassword(userId, hash, tx)`
     - `await sessionsRepo.revokeAllForUser(userId, currentSessionId, tx)` (thu hồi mọi phiên **trừ** `currentSessionId`).
- **Vì sao dùng transaction:** transaction = nhóm câu SQL "cùng thành công hoặc cùng huỷ". Nếu đổi mật khẩu xong mà thu hồi phiên bị lỗi, thì mật khẩu đã đổi nhưng kẻ gian vẫn đang đăng nhập. Transaction đảm bảo không xảy ra nửa vời như vậy.
- **Vì sao đăng xuất thiết bị khác:** người ta đổi mật khẩu thường vì nghi bị lộ. Kẻ gian đang đăng nhập ở máy khác phải bị đá ra. Thiết bị hiện tại thì giữ, kẻo user vừa đổi xong đã bị bắt đăng nhập lại.

**`deleteAccount(userId, input)` → `void`**

- **Để làm gì:** xử lý `DELETE /api/me`: user nhập lại mật khẩu để xác nhận, đúng thì xoá hẳn tài khoản (kèm mọi phiên).
- **Làm thế nào:**
  1. `const user = await this.getUser(userId)`.
  2. `await verifyPassword(input.password, user.password_hash)` ra `false` → `throw new UnauthorizedError("Password is incorrect", ErrorCode.WRONG_PASSWORD)`.
  3. `await usersRepo.delete(userId)`.
- **Vì sao bắt nhập lại mật khẩu:** ai cầm được access token (máy quên khoá, token bị lộ) cũng không xoá được tài khoản.

<a id="p1-b4-4"></a>

### 4.4. `src/modules/me/me.routes.ts`: thêm 3 route vào `meRouter`

[→ Code mẫu](#p2-b4-me-routes)

**File này để làm gì:** (đã có từ bước 2–3) nối URL với hàm của `MeService`. `meRouter` đã gắn `requireAuth` cho cả router, nên 3 route mới tự cần đăng nhập. `userId`, `sessionId` lấy từ `currentAuth(req)`.

Import thêm `changePasswordSchema`, `deleteAccountSchema`, `updateProfileSchema` từ `./me.schema`.

| Route           | Các bước trong handler                                                                                                                                                   | Trả về                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------- |
| `PATCH /`       | 1. `const input = updateProfileSchema.parse(req.body)`. 2. `await service.updateProfile(currentAuth(req).userId, input)`.                                                  | `200`, `res.json(<profile mới>)`        |
| `PUT /password` | 1. `const { userId, sessionId } = currentAuth(req)`. 2. `await service.changePassword(userId, sessionId, changePasswordSchema.parse(req.body))`.                            | `204`, `res.status(204).end()`          |
| `DELETE /`      | `await service.deleteAccount(currentAuth(req).userId, deleteAccountSchema.parse(req.body))`.                                                                                | `204`, `res.status(204).end()`          |

`meRouter` được mount ở `/api/me` (2.15), nên `PATCH /` chính là `PATCH /api/me`, `PUT /password` là `PUT /api/me/password`.

**Cạm bẫy:**

- Viết `UPDATE users SET name = $2, avatar_url = $3` (không `COALESCE`/`CASE`) → user chỉ gửi `name` thì `avatar_url` bị ghi đè thành `NULL`, mất ảnh.
- Đổi mật khẩu mà không thu hồi phiên khác → kẻ gian vẫn ở lại trong tài khoản tới 30 ngày (hạn refresh token).
- Trả `getUser(...)` thẳng ra API → lộ `password_hash`. Luôn đi qua `toPublicUser`.

<a id="p1-b4-test"></a>

**Test (`tests/profile.test.ts`):**

→ Code mẫu: [`tests/profile.test.ts`](#p2-b4-test-profile)

Đầu file giống các file test trước: `const app = createApp()`, `beforeAll(migrate)`, `beforeEach(resetDb)`, `afterAll(pool.end)`. Mỗi ca tạo user bằng `registerUser(app)` rồi gọi API với header `Authorization: u.bearer`.

| Ca                                                         | Mong đợi                                                                                                       |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `PATCH /api/me` gửi `name` + `avatarUrl`                   | `200`, body có tên và ảnh mới                                                                                  |
| User tên "An": gửi `{ avatarUrl: "https://..." }`, rồi `{ avatarUrl: null }` | Tên vẫn "An", `avatarUrl: null`                                                              |
| Body `{}` hoặc `{ avatarUrl: "javascript:alert(1)" }`      | `422`                                                                                                          |
| Login thêm 1 thiết bị, rồi đổi mật khẩu từ thiết bị đầu    | `204`; login mật khẩu cũ → 401, mật khẩu mới → 200; refresh của thiết bị kia → 401, của thiết bị này → 200      |
| Đổi mật khẩu, sai `currentPassword`                        | `401 WRONG_PASSWORD`                                                                                           |
| `newPassword` trùng `currentPassword`                      | `422`                                                                                                          |
| Xoá tài khoản đúng mật khẩu                                | `204`; `SELECT count(*)` bảng `users` = 0, `sessions` = 0                                                      |
| Xoá tài khoản sai mật khẩu                                 | `401`; `GET /api/me` vẫn `200`                                                                                 |

<a id="p1-b5"></a>

## Bước 5. Xác minh email + quên mật khẩu (SMTP)

**Mục tiêu:**

- Đăng ký xong, server gửi email chứa link `<APP_URL>/verify-email?token=abc`. User bấm link → web/mini-app mở trang `/verify-email`, lấy `abc` trên URL rồi gọi `POST /api/auth/email/verify { "token": "abc" }` → từ giờ `GET /api/me` trả `emailVerified: true`.
- `POST /api/auth/email/resend` (cần đăng nhập): gửi lại email xác minh.
- `POST /api/auth/password/forgot { "email": "an@example.com" }` → **luôn `204`** → nếu email có tài khoản thì gửi email chứa link `<APP_URL>/reset-password?token=xyz`.
- `POST /api/auth/password/reset { "token": "xyz", "newPassword": "..." }` → `204`, mật khẩu đổi, mọi thiết bị bị đăng xuất.

**Thuật ngữ của bước này:**

- **SMTP:** giao thức gửi email. Server mình kết nối tới 1 máy chủ SMTP (Gmail, SendGrid, Amazon SES...) và nhờ nó gửi thư. Dev dùng **Mailpit** (đã có trong `docker-compose.yml`): nhận mọi thư nhưng không gửi đi thật, xem thư ở http://localhost:8025.
- **Token 1 lần dùng:** chuỗi ngẫu nhiên nằm trong link email (`abc` ở trên). Ai cầm được link thì chứng minh được mình đọc được hộp thư đó. Dùng xong 1 lần là hết hiệu lực, và có hạn (xác minh email 24 giờ, đặt lại mật khẩu 30 phút).

**Luồng xác minh email:**

```
register → INSERT users → sendVerification(user):
              token = randomToken()                                  ("abc")
              transaction: huỷ link xác minh cũ + INSERT user_tokens(sha256("abc"), hết hạn sau 24 giờ)
              gửi email chứa <APP_URL>/verify-email?token=abc  (CHẠY NỀN, không await)
         → trả 201 { user, tokens } như bước 2

user bấm link → web POST /api/auth/email/verify { token: "abc" }
              → UPDATE user_tokens SET used_at = now() WHERE hash = sha256("abc") AND chưa dùng AND chưa hết hạn RETURNING user_id
                 ├─ không có dòng → 400 INVALID_TOKEN
                 └─ có user_id    → UPDATE users SET email_verified_at = now() → 204
```

**Luồng quên mật khẩu:**

```
forgot(email) → có user? ── không ──→ 204 (không gửi gì, không cho biết)
                    │ có
                    ▼
       token = randomToken()                                         ("xyz")
       transaction: huỷ link reset cũ + INSERT user_tokens(sha256("xyz"), hết hạn sau 30 phút)
       gửi email chứa <APP_URL>/reset-password?token=xyz (CHẠY NỀN) → 204

reset(token, newPassword) → transaction:
       UPDATE user_tokens SET used_at = now() WHERE hash = sha256(token) AND chưa dùng AND chưa hết hạn RETURNING user_id
       ├─ không có → 400 INVALID_TOKEN (rollback)
       └─ có → đổi mật khẩu + đánh dấu email đã xác minh + THU HỒI MỌI PHIÊN → 204
```

<a id="p1-b5-1"></a>

### 5.1. env

→ Code mẫu: [`.env.example`](#p2-b5-env-example) · [`env.ts`](#p2-b5-env)

**Để làm gì:** server cần biết gửi thư qua máy chủ SMTP nào, và link trong thư trỏ về web ở địa chỉ nào.

Thêm vào `.env.example` (rồi copy sang `.env`) và khai báo trong `schema` của `src/config/env.ts`:

| Biến                     | Mặc định                    | Khai báo zod                         | Ý nghĩa                                                                                       |
| ------------------------ | --------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------- |
| `APP_URL`                | (bắt buộc)                  | `z.url()`                            | Địa chỉ web/mini-app. Dev: `http://localhost:5173`. Link trong email = `APP_URL` + đường dẫn |
| `SMTP_HOST`              | `localhost`                 | `z.string().default(...)`            | Máy chủ SMTP. Dev là Mailpit                                                                  |
| `SMTP_PORT`              | `1025`                      | `z.coerce.number().int().positive()` | Cổng SMTP. Mailpit `1025`; prod thường `587` (STARTTLS) hoặc `465` (SSL)                      |
| `SMTP_SECURE`            | `false`                     | `bool.default(false)` (xem dưới)     | `true` khi dùng cổng `465`                                                                    |
| `SMTP_USER`, `SMTP_PASS` | trống                       | `z.string().optional()`              | Tài khoản đăng nhập SMTP. Mailpit không cần nên để trống                                      |
| `MAIL_FROM`              | `Rian <no-reply@rian.tech>` | `z.string().default(...)`            | Người gửi hiện trong hộp thư                                                                  |

**Env dạng boolean (`SMTP_SECURE`):** mọi giá trị env đều là chuỗi. `z.coerce.boolean()` dùng `Boolean("false")` → ra `true` (chuỗi khác rỗng nào cũng là truthy), nên **không dùng được**. Khai báo ở đầu `env.ts`, ngoài `schema`:

- `const bool = z.enum(["true", "false"]).transform((v) => v === "true")`: chỉ nhận đúng chuỗi `"true"` hoặc `"false"`, rồi đổi thành boolean thật. Viết `SMTP_SECURE=yes` → báo lỗi lúc khởi động.

<a id="p1-b5-errors"></a>

**`src/errors.ts`:** thêm `export class TooManyRequestsError extends AppError`, giống các lớp lỗi ở bước 2: constructor nhận `message = "Too many requests"`, `code: ErrorCode = ErrorCode.TOO_MANY_REQUESTS`, gọi `super(429, message, code)`. Dùng khi user bấm "gửi lại email" liên tục (5.7). `ErrorCode` thêm 2 mã: `TOO_MANY_REQUESTS` và `EMAIL_ALREADY_VERIFIED` (bấm "gửi lại" khi email đã xác minh). [→ Code mẫu](#p2-b5-errors)

<a id="p1-b5-2"></a>

### 5.2. `migrations/002_user_tokens.sql`

[→ Code mẫu](#p2-b5-002-user-tokens)

**File này để làm gì:** tạo bảng `user_tokens`. Mỗi lần server gửi 1 email có link (xác minh email hoặc đặt lại mật khẩu) thì thêm 1 dòng ở đây. User bấm link thì server tìm dòng này để biết link của ai, còn hạn không, dùng chưa.

Tạo file mới trong `migrations/`. Lần chạy `pnpm dev` (hoặc `pnpm test`) kế tiếp, `migrate()` (1.8) thấy file chưa chạy và tự chạy nó.

| Cột                                                  | Ý nghĩa                                                                                       |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `id BIGSERIAL PRIMARY KEY`                           | Số tự tăng. Bảng này không lộ id ra ngoài nên không cần UUID                                  |
| `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE` | Link của user nào. Xoá user thì xoá luôn link của họ                              |
| `purpose TEXT NOT NULL CHECK (purpose IN ('verify_email', 'reset_password'))` | Link để xác minh email hay đặt lại mật khẩu. `CHECK` chặn giá trị khác |
| `token_hash TEXT NOT NULL UNIQUE`                    | `sha256` của token trong link. **Không lưu token gốc**: lộ DB cũng không dùng được link       |
| `expires_at TIMESTAMPTZ NOT NULL`                    | Hết hạn lúc nào                                                                               |
| `used_at TIMESTAMPTZ`                                | `NULL` = chưa dùng. Dùng rồi (hoặc bị huỷ vì đã gửi link mới) thì ghi thời điểm               |
| `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`      | Gửi lúc nào. Dùng để chặn "gửi lại" trong vòng 60 giây                                        |

Cuối file thêm `CREATE INDEX user_tokens_user ON user_tokens (user_id, purpose);`. Các câu "huỷ link cũ của user" và "lần gửi gần nhất của user" đều lọc theo `user_id` + `purpose`, có index thì không phải quét cả bảng.

<a id="p1-b5-3"></a>

### 5.3. `src/lib/mailer.ts`

[→ Code mẫu](#p2-b5-mailer)

**File này để làm gì:** gói việc "gửi 1 email" vào 1 chỗ. Service chỉ gọi `mailer.send({ to, subject, text })`, không cần biết thư đi qua SMTP hay đi đâu. Nhờ vậy test thay được bằng mailer giả, lưu thư vào mảng để đọc lại token (xem phần Test).

Cài sẵn ở 0.3: thư viện `nodemailer`.

- **`export interface MailMessage`**: 1 lá thư gồm `to` (email người nhận), `subject` (tiêu đề), `text` (nội dung chữ thường), `html?` (không bắt buộc).
- **`export interface Mailer`**: chỉ có 1 hàm `send: (msg: MailMessage) => Promise<void>`. Service khai báo cần "một `Mailer`", ai truyền gì vào cũng được miễn có `send`. Giống cách `PriceService` chỉ biết `PriceSource` ở guide giá vàng.

**`export class SmtpMailer implements Mailer`**: bản gửi thật qua SMTP, app chạy thật dùng cái này.

- **Làm thế nào:**
  1. Field `private readonly transport = nodemailer.createTransport({ ... })` với:
     - `host: env.SMTP_HOST`, `port: env.SMTP_PORT`, `secure: env.SMTP_SECURE`;
     - `auth`: có `env.SMTP_USER` thì `{ user: env.SMTP_USER, pass: env.SMTP_PASS }`, không có thì `undefined` (Mailpit không cần đăng nhập);
     - `connectionTimeout: 10_000`: máy chủ SMTP không trả lời sau 10 giây thì báo lỗi, không treo mãi.
  2. `send = async (msg) => { await this.transport.sendMail({ from: env.MAIL_FROM, ...msg }); }`.
- `createTransport` **chưa kết nối** tới SMTP. Lần `send` đầu tiên mới kết nối, nên tạo `SmtpMailer` lúc khởi động không lỗi dù Mailpit chưa bật.

<a id="p1-b5-4"></a>

### 5.4. `src/modules/auth/emails.ts`

[→ Code mẫu](#p2-b5-emails)

**File này để làm gì:** soạn nội dung 2 loại email (xác minh email, đặt lại mật khẩu). Chỉ tạo object `MailMessage`, **không gửi**. Service lấy object này rồi đưa cho `mailer.send`.

**`link(path, token)` → `string`**

- **Để làm gì:** tạo link đặt trong email. Ví dụ `link("/verify-email", "abc")` → `http://localhost:5173/verify-email?token=abc`.
- **Làm thế nào:** `` `${env.APP_URL}${path}?token=${token}` ``. Token tạo bằng `randomToken()` (2.5) là `base64url`, chỉ có chữ, số, `-`, `_`, nên đặt thẳng vào URL được.

**`export const verifyEmailMessage = (to, name, token)` → `MailMessage`**

- **Để làm gì:** thư gửi ngay sau khi đăng ký (và khi bấm "gửi lại"), chứa link xác minh email.
- **Làm thế nào:** `const url = link("/verify-email", token)`, trả:
  - `to`;
  - `subject: "Xác minh email của bạn"`;
  - `text`: chào `name`, link `url`, ghi "hết hạn sau 24 giờ", và "Nếu bạn không đăng ký, hãy bỏ qua email này". Xuống dòng bằng `\n`.

**`export const resetPasswordMessage = (to, name, token)` → `MailMessage`**

- **Để làm gì:** thư gửi khi user bấm "quên mật khẩu", chứa link đặt lại mật khẩu.
- **Làm thế nào:** giống trên, với `link("/reset-password", token)`, `subject: "Đặt lại mật khẩu"`, ghi "hết hạn sau 30 phút", và "Nếu bạn không yêu cầu, hãy bỏ qua email này. Mật khẩu hiện tại vẫn giữ nguyên".

Chỉ dùng `text`, không làm `html` cho gọn. Test đọc token từ `text` bằng regex `token=([\w-]+)`.

<a id="p1-b5-5"></a>

### 5.5. `src/modules/auth/user-tokens.repo.ts`

[→ Code mẫu](#p2-b5-user-tokens-repo)

**File này để làm gì:** server gửi email chứa link kiểu `<APP_URL>/verify-email?token=abc` (xác minh email) hoặc `<APP_URL>/reset-password?token=abc` (đặt lại mật khẩu). File này lưu và kiểm tra `abc` trong bảng `user_tokens` (5.2). DB chỉ lưu `sha256("abc")`, `abc` gốc chỉ nằm trong email.

```
gửi email:  invalidateAll (huỷ link cũ) → create (lưu sha256("abc")) → gửi email chứa link
bấm link:   web mở /verify-email?token=abc → POST /api/auth/email/verify { token: "abc" }
            → consume (đúng link, chưa dùng, chưa hết hạn → đánh dấu đã dùng, trả user_id)
gửi lại:    lastCreatedAt (gửi chưa tới 60 giây → 429) → gửi email như trên
```

Đầu file: `import { type Db, pool } from "@/db/pool"`. File export 2 thứ:

- **`export enum TokenPurpose { VERIFY_EMAIL = "verify_email", RESET_PASSWORD = "reset_password" }`**: link để xác minh email hay để đặt lại mật khẩu. Giá trị khớp `CHECK` của cột `purpose` (5.2). Service gọi `TokenPurpose.VERIFY_EMAIL`, không gõ chuỗi. Mọi hàm đều nhận `purpose`, để token của link xác minh email không đem đi đặt lại mật khẩu được.
- **`export const userTokensRepo = { ... }`**: object gồm 4 hàm `async` dưới đây. Hàm nào nhận `db: Db = pool` thì chạy câu SQL bằng `db.query(...)`: bình thường chạy trên `pool`, còn service truyền `tx` vào khi cần chạy chung 1 transaction (xem `withTransaction` ở 1.7).

**`create({ userId, purpose, tokenHash, ttlMinutes }, db = pool)` → `Promise<void>`**

- **Để làm gì:** lưu `sha256("abc")` của link sắp gửi, kèm hạn dùng (`ttlMinutes`: xác minh email 24 giờ, đặt lại mật khẩu 30 phút). Không lưu thì lúc user bấm link, `consume` không có gì để so.
- **Làm thế nào:** tham số đầu là 1 object `input`, gọi:

  ```
  await db.query(
    `INSERT INTO user_tokens (user_id, purpose, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(mins => $4))`,
    [input.userId, input.purpose, input.tokenHash, input.ttlMinutes],
  )
  ```

  `make_interval(mins => 30)` = khoảng thời gian 30 phút. Hạn tính bằng giờ của DB (`now()`), không dùng giờ của Node.

**`consume(tokenHash, purpose, db = pool)` → `Promise<string | undefined>`**

- **Để làm gì:** user bấm link trong email, web gửi `abc` lên server. Hàm này kiểm tra `sha256("abc")` có trong DB, chưa dùng, chưa hết hạn, rồi **đánh dấu đã dùng luôn** (link chỉ bấm được 1 lần). Trả `user_id` của người nhận link; `undefined` = link sai / đã dùng / hết hạn.
- **Làm thế nào:**
  1. `const { rows } = await db.query<{ user_id: string }>(sql, [tokenHash, purpose])` với `sql`:

     ```sql
     UPDATE user_tokens SET used_at = now()
      WHERE token_hash = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > now()
     RETURNING user_id
     ```

  2. `return rows[0]?.user_id`. Không dòng nào khớp điều kiện thì `rows` rỗng → `undefined`.
- **Vì sao 1 câu `UPDATE`, không `SELECT` rồi `UPDATE`:** 2 request cùng link chạy cùng lúc thì cả 2 `SELECT` đều thấy "chưa dùng" → 1 link dùng được 2 lần (gọi là _race condition_). Với 1 câu `UPDATE`, Postgres khoá dòng đó: request sau chờ request trước xong, lúc đó `used_at` đã có giá trị nên không khớp nữa.

**`invalidateAll(userId, purpose, db = pool)` → `Promise<void>`**

- **Để làm gì:** user bấm "gửi lại email xác minh" hay "quên mật khẩu" 3 lần thì hộp thư có 3 link. Trước khi gửi link mới, hàm này huỷ mọi link cũ chưa dùng cùng loại, chỉ link trong email mới nhất bấm được.
- **Làm thế nào:** `await db.query("UPDATE user_tokens SET used_at = now() WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL", [userId, purpose])`. Huỷ = đánh dấu như đã dùng, không xoá dòng.

**`lastCreatedAt(userId, purpose)` → `Promise<Date | undefined>`**

- **Để làm gì:** lấy thời điểm gửi email gần nhất, để chặn user bấm "gửi lại email" liên tục: chưa tới 60 giây kể từ lần trước → `429`. `undefined` = chưa gửi lần nào.
- **Làm thế nào:**
  1. `const { rows } = await pool.query<{ created_at: Date }>(sql, [userId, purpose])` với `sql` = `SELECT created_at FROM user_tokens WHERE user_id = $1 AND purpose = $2 ORDER BY created_at DESC LIMIT 1` (mới nhất lên đầu, lấy 1 dòng).
  2. `return rows[0]?.created_at`.
  - Chỉ đọc, không cần transaction, nên chạy thẳng trên `pool` và không nhận `db`.

<a id="p1-b5-users-repo"></a>

**`users.repo.ts`: thêm `markEmailVerified(id, db = pool)` → `Promise<void>`** [→ Code mẫu](#p2-b5-users-repo)

- **Để làm gì:** ghi nhận "email của user này đã xác minh". Gọi khi user bấm link xác minh email, và khi đặt lại mật khẩu thành công (mở được link trong hộp thư = sở hữu email). Từ đó `toPublicUser` trả `emailVerified: true`.
- **Làm thế nào:** `await db.query("UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()), updated_at = now() WHERE id = $1", [id])`.
  - `COALESCE(a, b)` trả `a` nếu `a` khác `NULL`, ngược lại trả `b`. Tức là: chưa xác minh thì ghi giờ hiện tại; đã xác minh rồi thì giữ thời điểm cũ. Gọi nhiều lần cũng không sao.

<a id="p1-b5-6"></a>

### 5.6. `auth.schema.ts`

[→ Code mẫu](#p2-b5-auth-schema)

**File này để làm gì:** kiểm tra body JSON của 3 route mới trước khi đưa vào service. Nhắc lại cách dùng (đã làm ở 2.11): mỗi route gọi `xxxSchema.parse(req.body)`:

- body đúng → trả object đã làm sạch (ví dụ email đã chuyển chữ thường);
- body sai → `parse` ném `ZodError` → `errorHandler` (1.5) trả `422 VALIDATION_ERROR` kèm `details` chỉ ra field nào sai. Handler không cần tự `if` kiểm tra.

Thêm vào file (cạnh các schema của bước 2, 3):

**`oneTimeToken`** = `z.string().min(1).max(200)`

- **Để làm gì:** luật chung cho field `token` (chuỗi `abc` lấy từ link email), dùng ở 2 schema dưới. Không cho rỗng; tối đa 200 ký tự để chặn ai gửi chuỗi vài MB. Token thật dài 43 ký tự.

**`export const verifyEmailSchema`** = `z.object({ token: oneTimeToken })`

- **Route dùng:** `POST /api/auth/email/verify`.
- **Body hợp lệ:** `{ "token": "abc" }`.
- **Body sai:** `{}` hoặc `{ "token": "" }` → `422`, `details[0].path = "token"`.

**`export const forgotPasswordSchema`** = `z.object({ email })`

- **Route dùng:** `POST /api/auth/password/forgot`.
- **Body hợp lệ:** `{ "email": "An@Example.com" }` → `parse` trả `{ email: "an@example.com" }`.
- `email` ở đây là đúng biến `email` đã khai báo ở 2.11 (`z.email().max(254).transform((e) => e.toLowerCase())`). Dùng lại nó nên email tự chuyển chữ thường, khớp với email đã lưu lúc đăng ký. Không chuyển thì `An@Example.com` không tìm thấy user.
- **Body sai:** `{ "email": "khong-phai-email" }` → `422`.

**`export const resetPasswordSchema`** = `z.object({ token: oneTimeToken, newPassword: passwordSchema })`

- **Route dùng:** `POST /api/auth/password/reset`.
- **Body hợp lệ:** `{ "token": "xyz", "newPassword": "matkhau-moi-123" }`.
- `passwordSchema` là luật mật khẩu ở 2.11 (8–128 ký tự). Dùng lại để mật khẩu đặt lại cũng phải đủ 8 ký tự như lúc đăng ký.
- **Body sai:** `newPassword` 3 ký tự → `422`, `details[0].path = "newPassword"`.

**`export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>`**

- **Để làm gì:** kiểu TypeScript của kết quả `parse`, ở đây là `{ token: string; newPassword: string }`. `z.infer` tự suy ra từ schema, khỏi viết tay 2 lần. `AuthService.resetPassword(input: ResetPasswordInput)` (5.7) dùng kiểu này.
- 2 schema kia không cần type riêng: route chỉ lấy 1 field (`.token`, `.email`) truyền thẳng vào service dưới dạng `string`.

<a id="p1-b5-7"></a>

### 5.7. `auth.service.ts`

[→ Code mẫu](#p2-b5-auth-service)

**File này để làm gì:** thêm vào `AuthService` logic của 4 route mới, và sửa `register` để gửi email xác minh. Service ghép các mảnh đã viết: `userTokensRepo` (5.5), `emails.ts` (5.4), `Mailer` (5.3).

**Hằng số** (đặt cạnh `PG_UNIQUE_VIOLATION`):

- `VERIFY_TTL_MINUTES = 24 * 60`: link xác minh email sống 24 giờ.
- `RESET_TTL_MINUTES = 30`: link đặt lại mật khẩu sống 30 phút (ngắn hơn vì nguy hiểm hơn: ai cầm link là đổi được mật khẩu).
- `RESEND_COOLDOWN_MS = 60_000`: phải chờ 60 giây giữa 2 lần bấm "gửi lại email".

**`export interface AuthDeps { mailer: Mailer }`**

- **Để làm gì:** liệt kê những thứ `AuthService` cần mà gọi ra bên ngoài app. Bước này chỉ có `mailer` (gửi email).

**`constructor(private readonly deps: AuthDeps)`** (mới: từ bước này `AuthService` **bắt buộc** nhận `deps`)

- **Để làm gì:** đưa mailer vào `AuthService` từ bên ngoài, thay vì service tự `new SmtpMailer()` bên trong. Kỹ thuật này gọi là _dependency injection_ (tiêm phụ thuộc): class không tự tạo thứ nó cần, ai tạo class thì truyền vào.
  - App chạy thật: `app.ts` truyền `SmtpMailer` → thư gửi qua SMTP thật.
  - Test: truyền `FakeMailer` → không gửi thư thật, chỉ lưu vào mảng để test đọc token trong thư.
  - Nếu service tự `new SmtpMailer()` bên trong thì test không thay được, mỗi lần chạy test là gửi thư thật (hoặc lỗi vì không có SMTP).
- **Làm thế nào:**
  1. Trong `class AuthService`, thêm dòng đầu tiên:

     ```ts
     export class AuthService {
       constructor(private readonly deps: AuthDeps) {}
       // ...register, login như cũ
     }
     ```

     `private readonly deps` ngay trong tham số constructor = TypeScript tự khai báo field `this.deps` và gán giá trị, khỏi viết `this.deps = deps`. `private`: chỉ dùng trong class; `readonly`: không gán lại được.
  2. Trong các method, gửi thư bằng `this.deps.mailer.send(msg)` (qua `sendInBackground` bên dưới). **Không** import `SmtpMailer` vào file này.
  3. Từ giờ `new AuthService()` không truyền gì sẽ báo lỗi TypeScript. Phải sửa `app.ts` thành `new AuthService(deps)` (xem 5.8).

**`private sendInBackground(msg: MailMessage)` → `void`**

- **Để làm gì:** gửi email mà **không bắt API chờ**. Viết hàm này trước vì các hàm dưới đều gọi nó.
- **Làm thế nào:** `this.deps.mailer.send(msg).catch((err) => logger.error({ err, to: msg.to }, "Send mail failed"))`. **Không `await`**.
- **Bắt buộc có `.catch`:** không có thì gửi lỗi (SMTP sập) thành _unhandled rejection_ (Promise lỗi mà không ai bắt), Node có thể tắt cả process.
- **Vì sao không await:**
  1. SMTP chậm (2–5 giây) hoặc sập thì API vẫn trả lời ngay.
  2. `forgotPassword` trả lời nhanh như nhau dù email có tồn tại hay không. Nếu await thì email có thật chậm hơn vài giây, kẻ gian đo thời gian là biết email nào đã đăng ký.
  - Đổi lại: gửi lỗi thì user không biết, chỉ có log. Muốn chắc chắn gửi được (có thử lại) thì xem "Mở rộng sau" ở [file 04](04-ZALO-MINI-APP.md#mo-rong).

**`private sendVerification(user: UserRow)` → `Promise<void>`**

- **Để làm gì:** tạo link xác minh mới cho `user` và gửi email. Gọi ở `register` (vừa đăng ký) và `resendVerification` (bấm "gửi lại").
- **Làm thế nào:**
  1. `const token = randomToken()` (2.5): chuỗi ngẫu nhiên, là `abc` trong link.
  2. `await withTransaction(async (tx) => { ... })`, bên trong (cả 2 câu truyền `tx`):
     - `await userTokensRepo.invalidateAll(user.id, TokenPurpose.VERIFY_EMAIL, tx)`: huỷ link xác minh cũ.
     - `await userTokensRepo.create({ userId: user.id, purpose: TokenPurpose.VERIFY_EMAIL, tokenHash: sha256(token), ttlMinutes: VERIFY_TTL_MINUTES }, tx)`.
  3. **Sau** transaction: `this.sendInBackground(verifyEmailMessage(user.email, user.name, token))`. Gửi `token` gốc trong thư, DB chỉ có hash.
- **Vì sao cần transaction:** huỷ link cũ mà tạo link mới lỗi thì user không còn link nào dùng được. Chung transaction thì cả 2 cùng thành công hoặc cùng huỷ.

**`register(input, client)`** (sửa hàm của bước 2)

- **Để làm gì:** đăng ký xong thì gửi luôn email xác minh.
- **Làm thế nào:**
  1. `const passwordHash = await hashPassword(input.password)` như cũ.
  2. Khai báo `let user: UserRow;` **trước** `try`.
  3. `try` giờ **chỉ bọc** `user = await usersRepo.create({ email: input.email, passwordHash, name: input.name })`. `catch` giữ như cũ: `PG_UNIQUE_VIOLATION` → `ConflictError("Email already registered", ErrorCode.EMAIL_TAKEN)`, lỗi khác `throw err`.
  4. Sau `try`: `await this.sendVerification(user)`.
  5. `return { user: toPublicUser(user), tokens: await startSession(user, client) }`.
- **Vì sao thu hẹp `try`:** `catch` chỉ dành cho lỗi email trùng của câu `INSERT`. Để `sendVerification` trong `try` thì lỗi của nó cũng đi qua `catch`, dễ xử lý nhầm.

**`verifyEmail(token)` → `Promise<void>`**

- **Để làm gì:** xử lý `POST /api/auth/email/verify`: user bấm link xác minh, web gửi `token` lên.
- **Làm thế nào:**
  1. `const userId = await userTokensRepo.consume(sha256(token), TokenPurpose.VERIFY_EMAIL)`. Băm token nhận được rồi mới tìm, vì DB chỉ lưu hash.
  2. `!userId` → `throw new BadRequestError("Invalid or expired link", ErrorCode.INVALID_TOKEN)` (`400`).
  3. `await usersRepo.markEmailVerified(userId)`.

**`resendVerification(userId)` → `Promise<void>`**

- **Để làm gì:** xử lý `POST /api/auth/email/resend`: user đã đăng nhập, chưa nhận được (hoặc làm mất) email xác minh, bấm "gửi lại".
- **Làm thế nào:**
  1. `const user = await usersRepo.findById(userId)`. Không có (token còn hạn nhưng user đã bị xoá) → `throw new UnauthorizedError()` (`401 UNAUTHORIZED`).
  2. `user.email_verified_at` khác `null` (đã xác minh rồi) → `throw new BadRequestError("Email already verified", ErrorCode.EMAIL_ALREADY_VERIFIED)`.
  3. `const last = await userTokensRepo.lastCreatedAt(userId, TokenPurpose.VERIFY_EMAIL)`. `last` có và `Date.now() - last.getTime() < RESEND_COOLDOWN_MS` → `throw new TooManyRequestsError("Please wait before requesting another email")` (`429`).
  4. `await this.sendVerification(user)`.

**`forgotPassword(email)` → `Promise<void>`**

- **Để làm gì:** xử lý `POST /api/auth/password/forgot`: user quên mật khẩu, nhập email để nhận link đặt lại.
- **Làm thế nào:**
  1. `const user = await usersRepo.findByEmail(email)`. Không có → `return` (không gửi gì, **không báo lỗi**).
  2. Giống `sendVerification`, chỉ khác: purpose `TokenPurpose.RESET_PASSWORD`, `ttlMinutes: RESET_TTL_MINUTES`, thư `resetPasswordMessage(user.email, user.name, token)`.
- **Vì sao không báo "email không tồn tại":** báo thì kẻ gian nhập thử hàng loạt email là biết email nào có tài khoản. Route luôn trả `204` dù có user hay không.

**`resetPassword(input: ResetPasswordInput)` → `Promise<void>`**

- **Để làm gì:** xử lý `POST /api/auth/password/reset`: user bấm link trong email, nhập mật khẩu mới, web gửi `{ token, newPassword }` lên.
- **Làm thế nào:**
  1. `const hash = await hashPassword(input.newPassword)` **trước**, ngoài transaction (scrypt mất ~80ms, không giữ transaction lâu vậy).
  2. `await withTransaction(async (tx) => { ... })`, mọi câu truyền `tx`:
     - `const userId = await userTokensRepo.consume(sha256(input.token), TokenPurpose.RESET_PASSWORD, tx)`. `!userId` → `throw new BadRequestError("Invalid or expired link", ErrorCode.INVALID_TOKEN)`. Ném lỗi trong `withTransaction` thì transaction rollback.
     - `await usersRepo.updatePassword(userId, hash, tx)`.
     - `await usersRepo.markEmailVerified(userId, tx)`: mở được link trong hộp thư nghĩa là người đó sở hữu email.
     - `await sessionsRepo.revokeAllForUser(userId, undefined, tx)`: `exceptId` = `undefined` → thu hồi **mọi** phiên, đăng xuất mọi thiết bị.
- **Vì sao đăng xuất mọi thiết bị:** người ta reset mật khẩu thường vì bị lộ. Kẻ gian đang đăng nhập phải bị đá ra. Khác đổi mật khẩu (4.3): ở đây user chưa đăng nhập, không có "thiết bị hiện tại" để giữ lại.

<a id="p1-b5-8"></a>

### 5.8. `auth.routes.ts` + `app.ts`

→ Code mẫu: [`auth.routes.ts`](#p2-b5-auth-routes) · [`app.ts`](#p2-b5-app)

**`auth.routes.ts`:** trong `authRouter(service)`, thêm 4 route. Import thêm 3 schema của 5.6, và `currentAuth`, `requireAuth` từ `@/middleware/auth`. Cả 4 route trả `204` không body (`res.status(204).end()`).

| Route                   | Các bước trong handler                                                                                    | Cần đăng nhập |
| ----------------------- | --------------------------------------------------------------------------------------------------------- | ------------- |
| `POST /email/verify`    | `await service.verifyEmail(verifyEmailSchema.parse(req.body).token)`                                      |               |
| `POST /email/resend`    | `await service.resendVerification(currentAuth(req).userId)`                                               | ✓             |
| `POST /password/forgot` | `await service.forgotPassword(forgotPasswordSchema.parse(req.body).email)`                                |               |
| `POST /password/reset`  | `await service.resetPassword(resetPasswordSchema.parse(req.body))`                                        |               |

- `/email/resend` cần biết ai đang gọi, nên gắn `requireAuth` **riêng cho route này**, đặt trước handler: `r.post("/email/resend", requireAuth, async (req, res) => { ... })`. Các route khác user chưa đăng nhập (đang ở màn quên mật khẩu, hoặc mở link email trên máy khác), nên không gắn.

**`app.ts`:**

**`export interface AppDeps { mailer: Mailer }`**

- **Để làm gì:** gom những thứ app gọi ra bên ngoài vào 1 chỗ. Chạy thật thì dùng `SmtpMailer`; test truyền `FakeMailer` để không gửi thư thật và đọc được token.

**`createApp(overrides: Partial<AppDeps> = {})`** (sửa)

- **Làm thế nào:**
  1. `const deps: AppDeps = { mailer: overrides.mailer ?? new SmtpMailer() }`. `Partial<AppDeps>` = mọi field của `AppDeps` đều không bắt buộc; không truyền `mailer` thì dùng bản thật.
  2. Đổi `new AuthService()` thành `new AuthService(deps)`.

**Vì sao link email dẫn về web rồi web mới POST, không phải `GET /api/auth/email/verify?token=`?** Gmail, Outlook và các phần mềm diệt virus **tự mở mọi link trong email** để quét. Nếu link là GET và tự xác minh / dùng token thì token bị dùng mất trước khi user kịp bấm. Web mở trang trước (GET trang web không đổi gì), rồi mới POST.

**Cạm bẫy:**

- Lưu token gốc trong DB → lộ DB là reset được mật khẩu của mọi người. Chỉ lưu `sha256`.
- `forgot-password` trả 404 khi email không tồn tại → kẻ gian dò được email nào có tài khoản.
- `await` việc gửi mail → SMTP sập là đăng ký lỗi theo; email có thật trả lời chậm hơn email không có.
- Reset mật khẩu mà không thu hồi phiên → kẻ gian đã vào được tài khoản vẫn ở lại.
- Không huỷ link cũ khi gửi link mới → mọi link từng gửi đều còn dùng được tới khi hết hạn.
- Dùng `z.coerce.boolean()` cho `SMTP_SECURE` → `SMTP_SECURE=false` vẫn thành `true`.

<a id="p1-b5-test"></a>

**Test:**

→ Code mẫu: [`tests/helpers.ts`](#p2-b5-test-helpers) · [`tests/email.test.ts`](#p2-b5-test-email)

**`tests/helpers.ts`:**

- **`export class FakeMailer implements Mailer`**: mailer giả, **không gửi thư**, chỉ lưu vào mảng.
  - `readonly sent: MailMessage[] = []`; `send = async (msg) => { this.sent.push(msg); }`.
  - `lastToken(to)` → `string`: lấy token trong thư gần nhất gửi tới `to`, để test "bấm link". Làm thế nào: `this.sent.filter((m) => m.to === to).at(-1)`, rồi `text.match(/token=([\w-]+)/)?.[1]`. Không có thì `throw new Error(...)`.
- **`export const testApp = ()`** → `{ app, mailer }`: `const mailer = new FakeMailer()`, trả `{ app: createApp({ mailer }), mailer }`.
- Các file test cũ (`auth`, `sessions`, `profile`) đổi `const app = createApp()` thành `const { app } = testApp()`. Không đổi thì test chạy `SmtpMailer` thật.

**`tests/email.test.ts`** (`beforeEach` thêm `mailer.sent.length = 0` để xoá thư của test trước):

| Ca                                         | Mong đợi                                                                                                   |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Đăng ký                                    | Thư chứa `http://localhost:5173/verify-email?token=`; verify bằng token đó → `204`; `/me` có `emailVerified: true` |
| Verify cùng token lần 2                    | `400 INVALID_TOKEN`                                                                                        |
| Đọc `token_hash` trong DB                  | Khác token trong thư, khớp `/^[0-9a-f]{64}$/`                                                              |
| Sửa `expires_at` về quá khứ rồi verify     | `400`                                                                                                      |
| Lùi `created_at` 2 phút → resend → resend  | Lần 1 `204`, lần 2 `429`; link cũ → `400`, link mới → `204`                                                |
| Đã xác minh rồi mà resend                  | `EMAIL_ALREADY_VERIFIED`                                                                                   |
| Forgot với email không tồn tại             | `204`, `mailer.sent` rỗng                                                                                  |
| Forgot (email viết HOA) → reset            | `204`; login mật khẩu cũ `401`, mới `200`; `emailVerified: true`; refresh token cũ `401`                   |
| Forgot 2 lần → reset bằng link 1, link 2   | Link 1 `400`; link 2 lần đầu `204`, lần hai `400`                                                          |
| Gán `mailer.send` ném lỗi rồi register     | Vẫn `201`                                                                                                  |

**Thử bằng tay:** `pnpm dev`, gọi `POST /api/auth/register`, mở http://localhost:8025 thấy thư "Xác minh email của bạn". Copy token trong link, gọi `POST /api/auth/email/verify { "token": "..." }` → `204`.

<a id="p1-b6"></a>

## Bước 6. Phân quyền + rate limit

**Mục tiêu:**

- **Phân quyền (authorization):** đăng nhập rồi (authentication) chưa đủ, còn phải xem người đó **được phép** làm gì. Bước này thêm 2 API chỉ admin gọi được, user thường gọi thì nhận `403 FORBIDDEN`:
  - `GET /api/admin/users?q=binh&limit=20&offset=0`: xem danh sách user, tìm theo email / tên, có phân trang.
  - `PATCH /api/admin/users/:id/role` body `{ "role": "admin" }`: đổi quyền của 1 user.
- **Rate limit (giới hạn số lần gọi):** các route login, register, xác minh email, quên / đặt lại mật khẩu chỉ cho mỗi IP gọi tối đa `AUTH_RATE_LIMIT_MAX` lần (mặc định 10) trong 15 phút. Quá thì `429 TOO_MANY_REQUESTS`. Mục đích: chặn kẻ gian thử hàng nghìn mật khẩu cho 1 email, hoặc spam email quên mật khẩu.

**Luồng 1 request admin:**

```
GET /api/admin/users + "Authorization: Bearer <accessToken>"
  → requireAuth        (token hợp lệ? gắn req.auth = { userId, sessionId, role })   sai → 401
  → requireRole(Role.ADMIN) (req.auth.role có phải "admin"?)                         không → 403
  → handler            → usersRepo.list(...) → 200 { items, total }
```

**Luồng rate limit:**

```
POST /api/auth/login → limit (IP này đã gọi bao nhiêu lần trong 15 phút?)
                         ├─ chưa quá → handler login như cũ
                         └─ quá      → next(TooManyRequestsError) → errorHandler → 429 JSON
```

<a id="p1-b6-errors"></a>

**`src/errors.ts`:** thêm mã `CANNOT_CHANGE_OWN_ROLE` vào `ErrorCode` (`CANNOT_CHANGE_OWN_ROLE = "CANNOT_CHANGE_OWN_ROLE",`): admin tự đổi quyền của chính mình (6.6). [→ Code mẫu](#p2-b6-errors)

<a id="p1-b6-1"></a>

### 6.1. env

→ Code mẫu: [`.env.example`](#p2-b6-env-example) · [`env.ts`](#p2-b6-env)

Thêm 2 biến vào `.env.example`, `.env` và `schema` trong `env.ts`:

| Biến                  | Zod                                           | Giá trị dev | Ý nghĩa                                                                                     |
| --------------------- | --------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------- |
| `AUTH_RATE_LIMIT_MAX` | `z.coerce.number().int().positive().default(10)` | `10`        | Mỗi IP được gọi tối đa bao nhiêu lần / 15 phút vào các route login, register, quên mật khẩu |
| `TRUST_PROXY`         | `z.coerce.number().int().min(0).default(0)`   | `0`         | Có bao nhiêu proxy đứng trước app. Chạy thẳng trên máy: `0`. Chạy sau Caddy / Nginx: `1`    |

**Proxy và `TRUST_PROXY` là gì:** trên server thật, request của người dùng đi qua Caddy (proxy) rồi Caddy mới chuyển vào app. Với app, mọi request đều "đến từ" IP của Caddy. Caddy ghi IP thật của người dùng vào header `X-Forwarded-For`. `TRUST_PROXY = 1` bảo Express: "tin 1 proxy đứng trước, lấy IP thật trong `X-Forwarded-For`". Rate limit đếm theo `req.ip`, nên IP sai là đếm sai (xem Cạm bẫy ở 6.7).

<a id="p1-b6-2"></a>

### 6.2. `src/middleware/auth.ts`: `requireRole(...roles)`

[→ Code mẫu](#p2-b6-auth)

**File này để làm gì:** đã có `requireAuth` (bước 2) kiểm tra "đã đăng nhập chưa". Giờ thêm `requireRole` kiểm tra "đăng nhập rồi, nhưng có đúng quyền không". Router admin (6.6) gắn cả 2.

**`export const requireRole = (...roles: Role[])` → `RequestHandler`**

- **Để làm gì:** chặn user thường gọi API của admin. Viết `requireRole(Role.ADMIN)` là được 1 middleware chỉ cho user có `role` = `"admin"` đi tiếp. Nhận nhiều role (`...roles`) để sau này thêm `MOD` vào enum `Role` rồi viết được `requireRole(Role.ADMIN, Role.MOD)`.
- **Đây là hàm trả về middleware** (không phải middleware): gọi `requireRole(Role.ADMIN)` lúc gắn router thì nó trả về hàm `(req, _res, next) => {...}`, Express gọi hàm đó cho từng request.
- **Làm thế nào:** `return (req, _res, next) => { ... }`, bên trong:
  1. `!req.auth` → `return next(new UnauthorizedError())` (`401 UNAUTHORIZED`). Chỉ xảy ra khi quên gắn `requireAuth` phía trước.
  2. `!roles.includes(req.auth.role)` → `return next(new ForbiddenError("Insufficient role"))` (`403 FORBIDDEN`).
  3. Còn lại → `next()`.
- **401 khác 403 thế nào:** `401` = "tôi không biết bạn là ai" (thiếu token / token sai). `403` = "tôi biết bạn là ai, nhưng bạn không được làm việc này".
- **`role` lấy từ access token, không tra DB.** Nên admin đổi quyền 1 user thì quyền mới chỉ có hiệu lực **khi user đó refresh lần tới** (access token sống tối đa 15 phút). Lúc refresh, `rotate` (bước 3) đọc `role` mới nhất từ DB và ký vào token mới.

<a id="p1-b6-3"></a>

### 6.3. `src/middleware/rate-limit.ts`: `authRateLimit(max)`

[→ Code mẫu](#p2-b6-rate-limit)

**File này để làm gì:** tạo middleware đếm số lần mỗi IP gọi vào các route nhạy cảm (login, register...). Dùng thư viện `express-rate-limit` (đã cài ở 0.3), mình chỉ cấu hình.

**`export const authRateLimit = (max: number)` → `RequestHandler`**

- **Để làm gì:** không có giới hạn thì kẻ gian viết script gọi `POST /api/auth/login` 1 triệu lần với 1 email để dò mật khẩu, hoặc gọi `POST /api/auth/password/forgot` liên tục để spam hộp thư người khác. Với `authRateLimit(10)`: mỗi IP chỉ được 10 lần / 15 phút, lần 11 nhận `429`.
- **Làm thế nào:** `import rateLimit from "express-rate-limit"`, rồi `return rateLimit({ ... })` với:
  - `windowMs: 15 * 60_000`: cửa sổ đếm 15 phút (tính bằng mili giây).
  - `limit: max`: số lần tối đa trong 1 cửa sổ.
  - `standardHeaders: "draft-8"`: mỗi response có header `RateLimit` cho client biết còn bao nhiêu lượt, bao lâu nữa được reset.
  - `legacyHeaders: false`: tắt các header kiểu cũ `X-RateLimit-*`.
  - `handler: (_req, _res, next) => next(new TooManyRequestsError("Too many attempts, try again later"))`. Mặc định thư viện trả về **text** thường; chuyển lỗi sang `errorHandler` để client nhận đúng dạng JSON `{ error: { code: "TOO_MANY_REQUESTS", ... } }` như mọi lỗi khác. `TooManyRequestsError` đã thêm ở bước 5.
- **Gắn vào route nào** (làm ở 6.4):
  - **Có:** `POST /register`, `/login`, `/email/verify`, `/password/forgot`, `/password/reset` (và các route đăng nhập ở phase sau).
  - **Không:** `POST /refresh`. App tự gọi refresh mỗi 15 phút, mở nhiều tab là gọi nhiều hơn. Dính rate limit thì refresh lỗi và người dùng bị đăng xuất vô cớ. `/logout`, `/email/resend` cũng không gắn (resend đã có cooldown 60 giây ở bước 5).

<a id="p1-b6-4"></a>

### 6.4. `auth.routes.ts`

[→ Code mẫu](#p2-b6-auth-routes)

**Sửa để làm gì:** gắn rate limit vào các route ở danh sách "Có" của 6.3.

**`export const authRouter = (service: AuthService, opts: { rateLimitMax: number })` → `Router`**

- **Thay đổi:** thêm tham số thứ 2 `opts`. `app.ts` (6.7) truyền `{ rateLimitMax: 10 }` (từ env), test truyền số nhỏ như `3` để thử nhanh.
- **Làm thế nào:**
  1. Import `authRateLimit` từ `@/middleware/rate-limit`.
  2. Đầu hàm, ngay sau `const r = Router()`: `const limit = authRateLimit(opts.rateLimitMax)`.
  3. Chèn `limit` vào giữa đường dẫn và handler của 5 route, ví dụ: `r.post("/login", limit, async (req, res) => { ... })`. Express chạy `limit` trước; quá giới hạn thì handler không chạy.
  4. Route `/refresh`, `/logout`, `/email/resend` giữ nguyên, không thêm `limit`.
- **Vì sao tạo `limit` bên trong hàm, không phải `const limit = authRateLimit(10)` ở đầu file:** mỗi lần gọi `authRateLimit` là 1 bộ đếm mới. Tạo trong hàm thì mỗi app (`createApp()`) có bộ đếm riêng. Nếu để chung ở cấp file, test này gọi login 3 lần thì test sau bị tính tiếp từ lần thứ 4.

<a id="p1-b6-5"></a>

### 6.5. `users.repo.ts`: `setRole`, `list`

[→ Code mẫu](#p2-b6-users-repo)

**Thêm để làm gì:** 2 hàm cho trang admin (6.6): đổi quyền 1 user, và xem danh sách user. Thêm vào object `usersRepo`, cả 2 chạy thẳng trên `pool` (không nhận `db`, không dùng trong transaction).

**`setRole(id: string, role: Role)` → `UserRow` hoặc `undefined`**

- **Để làm gì:** admin gọi `PATCH /api/admin/users/<id>/role { "role": "admin" }` → hàm này sửa cột `role` của user `<id>` trong DB. Trả dòng user sau khi sửa để route trả về cho admin; `undefined` = không có user với id đó (route trả 404).
- **Làm thế nào:**
  ```sql
  UPDATE users SET role = $2, updated_at = now() WHERE id = $1 RETURNING *
  ```
  với tham số `[id, role]`, trả `rows[0]`.

**`list({ limit, offset, q }: { limit: number; offset: number; q?: string })` → `{ items: UserRow[], total: number }`**

- **Để làm gì:** trang admin hiện bảng user, mỗi trang 20 người, có ô tìm kiếm. Ví dụ admin gõ "binh", xem trang 2:
  - `q = "binh"`: chỉ lấy user có email **hoặc** tên chứa "binh", không phân biệt hoa thường (`"BINH"` cũng khớp).
  - `limit = 20`, `offset = 20`: bỏ qua 20 dòng đầu, lấy 20 dòng tiếp (= trang 2).
  - Trả `items` = 20 user của trang đó, `total` = tổng số user khớp "binh" (ví dụ 45). Web dùng `total` để vẽ số trang: 45 / 20 → 3 trang.
- **Làm thế nào:**
  1. Viết điều kiện lọc 1 lần, dùng cho cả 2 câu SQL:
     ```ts
     const where =
       "($1::text IS NULL OR strpos(lower(email), lower($1)) > 0 OR strpos(lower(name), lower($1)) > 0)";
     ```
     - `strpos(a, b) > 0` = chuỗi `a` có chứa `b`. `lower(...)` 2 bên để không phân biệt hoa thường.
     - Không gửi `q` thì truyền `null`: `$1::text IS NULL` đúng → lấy hết. Phải ép `::text` vì Postgres không đoán được kiểu của `NULL`.
  2. Câu lấy trang: `` `SELECT * FROM users WHERE ${where} ORDER BY created_at DESC LIMIT $2 OFFSET $3` `` với `[q ?? null, limit, offset]`. User mới tạo lên đầu.
  3. Câu đếm: `` `SELECT count(*)::int AS n FROM users WHERE ${where}` `` với `[q ?? null]`. Phải `::int`, vì `count(*)` trả kiểu `bigint` và thư viện `pg` đổi `bigint` thành **chuỗi** (`"45"`), không phải số.
  4. Chạy 2 câu cùng lúc: `const [items, total] = await Promise.all([pool.query(...), pool.query(...)])`.
  5. `return { items: items.rows, total: total.rows[0]?.n ?? 0 }`.
- **Vì sao không dùng `LIKE '%' || q || '%'`:** trong `LIKE`, `%` và `_` là ký tự đại diện. Admin gõ `_` thì khớp mọi user, phải escape mới đúng. `strpos` tìm đúng chuỗi con, không có ký tự đặc biệt.

<a id="p1-b6-6"></a>

### 6.6. `src/modules/admin/admin.routes.ts`: `adminRouter()`

[→ Code mẫu](#p2-b6-admin-routes)

**File này để làm gì:** chứa 2 API của trang quản trị: xem danh sách user và đổi quyền user. Logic ít nên không tách service, router gọi thẳng `usersRepo`.

**3 schema khai báo đầu file** (ngoài hàm `adminRouter`), dùng để kiểm tra dữ liệu gửi lên, sai thì `parse` ném lỗi → `errorHandler` trả `422 VALIDATION_ERROR`:

- `listQuery` kiểm tra **query string** của `GET /users?q=binh&limit=20&offset=0`:
  ```ts
  const listQuery = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    offset: z.coerce.number().int().min(0).default(0),
    q: z.string().trim().min(1).max(100).optional(),
  });
  ```
  Query string luôn là **chuỗi** (`"20"`, không phải `20`), nên phải `z.coerce.number()` để đổi sang số. `limit` tối đa 100 để không ai xin 1 triệu dòng một lúc. Ví dụ `?limit=abc` → 422.
- `idParam` kiểm tra `:id` trên URL: `z.object({ id: z.uuid() })`. Không kiểm tra thì `/users/abc/role` đi thẳng vào SQL, Postgres báo lỗi kiểu `uuid` → `500`.
- `roleBody` kiểm tra body của `PATCH`: `z.object({ role: z.enum(Role) })` (zod 4 nhận thẳng TS enum, chỉ cho giá trị `"user"` / `"admin"`). Body hợp lệ: `{ "role": "admin" }`. Gửi `{ "role": "boss" }` → 422.

**`export const adminRouter = ()` → `Router`**

- **Để làm gì:** gom 2 route admin, mọi route bên trong đều bắt buộc đăng nhập **và** là admin. `app.ts` mount nó ở `/api/admin`.
- **Làm thế nào:**
  1. `const r = Router()`.
  2. `r.use(requireAuth, requireRole(Role.ADMIN))`: gắn cho **cả router**, nên route nào thêm vào sau cũng tự được bảo vệ, không sợ quên.
  3. **`GET /users`:**
     - `usersRepo.list(listQuery.parse(req.query))`.
     - Trả `res.json({ items: items.map(toPublicUser), total })`. Mỗi user phải qua `toPublicUser` để không lộ `password_hash`.
  4. **`PATCH /users/:id/role`:**
     1. `const { id } = idParam.parse(req.params)` (user cần đổi quyền), `const { role } = roleBody.parse(req.body)`.
     2. `id === currentAuth(req).userId` (admin đang tự đổi quyền mình) → `throw new BadRequestError("Cannot change your own role", ErrorCode.CANNOT_CHANGE_OWN_ROLE)` (`400`). Lý do: admin cuối cùng tự hạ mình xuống `user` thì hệ thống không còn ai là admin.
     3. `const user = await usersRepo.setRole(id, role)`. `undefined` → `throw new NotFoundError("User not found", ErrorCode.USER_NOT_FOUND)` (`404`).
     4. `res.json(toPublicUser(user))`.
  5. `return r`.

<a id="p1-b6-7"></a>

### 6.7. `app.ts`

[→ Code mẫu](#p2-b6-app)

**Sửa để làm gì:** bật `trust proxy`, truyền giới hạn rate limit vào `authRouter`, và mount router admin.

- **`export interface AppDeps`** thêm field `authRateLimitMax: number` (giờ có `mailer` và `authRateLimitMax`).
- **`createApp(overrides: Partial<AppDeps> = {})`**, sửa:
  1. Dựng `deps`: thêm `authRateLimitMax: overrides.authRateLimitMax ?? env.AUTH_RATE_LIMIT_MAX`. Chạy thật thì lấy từ env (10); test truyền `testApp({ authRateLimitMax: 3 })` để chỉ cần gọi 4 lần là thấy 429.
  2. Ngay sau `app.disable("x-powered-by")`: `app.set("trust proxy", env.TRUST_PROXY)`. Từ đây `req.ip` là IP thật của người dùng khi chạy sau Caddy (xem 6.1).
  3. Mount auth: `app.use("/api/auth", authRouter(new AuthService(deps), { rateLimitMax: deps.authRateLimitMax }))`.
  4. Thêm `app.use("/api/admin", adminRouter())` sau dòng mount `/api/me`, trước `notFoundHandler`.
- **`tests/helpers.ts`**, sửa `testApp`:
  ```ts
  export const testApp = (overrides: Partial<AppDeps> = {}) => {
    const mailer = new FakeMailer();
    return { app: createApp({ mailer, ...overrides }), mailer };
  }
  ```
  `Partial<AppDeps>` = object có các field của `AppDeps` nhưng field nào cũng không bắt buộc.

**Tạo admin đầu tiên:** API đổi quyền chỉ admin gọi được, mà lúc đầu chưa có admin nào. Nên admin đầu tiên phải sửa thẳng trong DB:

```bash
docker compose exec db psql -U app -d auth -c "UPDATE users SET role='admin' WHERE email='ban@rian.tech';"
```

Sau đó người đó gọi `POST /api/auth/refresh` (hoặc đăng nhập lại) để nhận access token mới có `role: "admin"`. Access token cũ vẫn ghi `role: "user"` (xem 6.2).

**Cạm bẫy:**

- **Chạy sau Caddy mà để `TRUST_PROXY=0`** → `req.ip` của mọi request đều là IP của Caddy → mọi người dùng chung 1 bộ đếm → 10 lần login của 10 người khác nhau là cả hệ thống bị chặn.
- **Đặt `TRUST_PROXY` lớn hơn số proxy thật** → Express tin cả header `X-Forwarded-For` do người dùng tự gửi. Kẻ gian gửi mỗi request 1 IP giả là qua mặt rate limit.
- **Bộ đếm nằm trong RAM của process:** restart server là đếm lại từ 0; chạy 2 instance thì mỗi instance đếm riêng (thực tế được gấp đôi lượt). Cách sửa xem [Mở rộng sau](04-ZALO-MINI-APP.md#mo-rong).

<a id="p1-b6-test"></a>

**Test (`tests/admin.test.ts`):**

→ Code mẫu: [`tests/helpers.ts`](#p2-b6-test-helpers) · [`tests/admin.test.ts`](#p2-b6-test-admin)

**`tests/helpers.ts`** thêm:

**`makeAdmin(app, u)` → chuỗi `"Bearer <accessToken mới>"`**

- **Để làm gì:** test API admin cần 1 user là admin. Hàm này biến user `u` (kết quả của `registerUser`) thành admin và trả header `Authorization` dùng ngay được.
- **Làm thế nào:**
  1. `pool.query("UPDATE users SET role = 'admin' WHERE id = $1", [u.user.id])`.
  2. `request(app).post("/api/auth/refresh").send({ refreshToken: u.tokens.refreshToken })`: refresh để lấy access token mang `role` mới (token cũ vẫn là `user`).
  3. Trả `` `Bearer ${res.body.tokens.accessToken}` ``.

**Các ca cần test:**

| Ca                                                                          | Mong đợi                                                                          |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| User thường gọi `GET /api/admin/users`                                      | `403`                                                                             |
| Đăng ký 3 user, 1 người thành admin, gọi `GET /api/admin/users`             | `body.total === 3`                                                                |
| `GET /api/admin/users?q=BINH&limit=10`                                      | `items` chỉ có `binh@example.com` (tìm không phân biệt hoa thường)                |
| Admin `PATCH /api/admin/users/<id người khác>/role { role: "admin" }`       | `body.role === "admin"`                                                           |
| Admin `PATCH` chính mình `{ role: "user" }`                                 | `body.error.code === ErrorCode.CANNOT_CHANGE_OWN_ROLE`                                    |
| `testApp({ authRateLimitMax: 3 })`, login sai 4 lần                         | 3 lần đầu `401`; lần 4 `429`, `error.code === ErrorCode.TOO_MANY_REQUESTS`, có header `ratelimit` |
| `testApp({ authRateLimitMax: 1 })`, đăng ký rồi refresh 3 lần liền          | Cả 3 lần `200` (refresh không bị tính)                                            |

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
/** Mọi mã lỗi API trả về. Client `switch` theo các giá trị này. */
export enum ErrorCode {
  APP_ERROR = "APP_ERROR",
  VALIDATION_ERROR = "VALIDATION_ERROR",
  INVALID_JSON = "INVALID_JSON",
  INTERNAL_ERROR = "INTERNAL_ERROR",
  NOT_FOUND = "NOT_FOUND",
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

export class NotFoundError extends AppError {
  constructor(message = "Not found", code: ErrorCode = ErrorCode.NOT_FOUND) {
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
import { AppError, ErrorCode, NotFoundError } from "@/errors";

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new NotFoundError(`Route ${req.method} ${req.path} not found`));
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    res.status(422).json({
      error: {
        code: ErrorCode.VALIDATION_ERROR,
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
      error: { code: ErrorCode.INVALID_JSON, message: "Malformed JSON body" },
    });
    return;
  }
  logger.error({ err }, "Unhandled error");
  res.status(500).json({
    error: { code: ErrorCode.INTERNAL_ERROR, message: "Internal server error" },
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
export const withTransaction = async <T>(
  fn: (tx: pg.PoolClient) => Promise<T>,
): Promise<T> => {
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
};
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
export const migrate = async (): Promise<void> => {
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
};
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

export const createApp = () => {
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
};
```

<a id="p2-b1-server"></a>

**`src/server.ts`** · [↑ Hướng dẫn](#p1-b1-server)

```ts
import { createApp } from "./app";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { migrate } from "./db/migrate";
import { pool } from "./db/pool";

const main = async () => {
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
};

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
import { ErrorCode } from "@/errors";

describe("app", () => {
  it("GET /health -> 200", async () => {
    const res = await request(createApp()).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
  });

  it("route lạ -> 404 JSON", async () => {
    const res = await request(createApp()).get("/khong-co");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe(ErrorCode.NOT_FOUND);
  });

  it("body JSON hỏng -> 400 INVALID_JSON", async () => {
    const res = await request(createApp())
      .post("/health")
      .set("Content-Type", "application/json")
      .send("{oops");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe(ErrorCode.INVALID_JSON);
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
/** Mọi mã lỗi API trả về. Client `switch` theo các giá trị này. */
export enum ErrorCode {
  APP_ERROR = "APP_ERROR",
  VALIDATION_ERROR = "VALIDATION_ERROR",
  INVALID_JSON = "INVALID_JSON",
  INTERNAL_ERROR = "INTERNAL_ERROR",
  NOT_FOUND = "NOT_FOUND",
  BAD_REQUEST = "BAD_REQUEST",
  UNAUTHORIZED = "UNAUTHORIZED",
  FORBIDDEN = "FORBIDDEN",
  CONFLICT = "CONFLICT",
  EMAIL_TAKEN = "EMAIL_TAKEN",
  INVALID_CREDENTIALS = "INVALID_CREDENTIALS",
  INVALID_TOKEN = "INVALID_TOKEN",
  USER_NOT_FOUND = "USER_NOT_FOUND",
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

const derive = (password: string, salt: Buffer): Promise<Buffer> => {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_LEN, PARAMS, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
};

/** Trả về chuỗi `scrypt:<salt hex>:<hash hex>` để lưu vào cột password_hash. */
export const hashPassword = async (password: string): Promise<string> => {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return `scrypt:${salt.toString("hex")}:${key.toString("hex")}`;
};

export const verifyPassword = async (
  password: string,
  stored: string,
): Promise<boolean> => {
  const [scheme, saltHex, keyHex] = stored.split(":");
  if (scheme !== "scrypt" || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, "hex");
  const actual = await derive(password, Buffer.from(saltHex, "hex"));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
};

// Hash của một mật khẩu giả. Email không tồn tại thì vẫn verify với hash này,
// để thời gian trả lời giống hệt trường hợp sai mật khẩu (không dò được email nào có tài khoản).
export const DUMMY_PASSWORD_HASH = hashPassword("dummy-password-for-timing");
```

<a id="p2-b2-crypto"></a>

**`src/lib/crypto.ts`** · [↑ Hướng dẫn](#p1-b2-5)

```ts
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** Chuỗi ngẫu nhiên an toàn, dùng được trong URL. 32 byte = 43 ký tự. */
export const randomToken = (bytes = 32): string => {
  return randomBytes(bytes).toString("base64url");
};

/** Token sinh ngẫu nhiên đủ dài thì chỉ cần SHA-256 (không cần scrypt như mật khẩu). */
export const sha256 = (value: string): string => {
  return createHash("sha256").update(value).digest("hex");
};

/** So sánh 2 chuỗi trong thời gian cố định, tránh lộ thông tin qua thời gian phản hồi. */
export const safeEqual = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
```

<a id="p2-b2-users-repo"></a>

**`src/modules/users/users.repo.ts`** · [↑ Hướng dẫn](#p1-b2-6)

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
  password_hash: string;
  name: string;
  avatar_url: string | null;
  role: Role;
  created_at: Date;
  updated_at: Date;
}

/** Dạng trả cho client. Không bao giờ trả password_hash. */
export const toPublicUser = (u: UserRow) => {
  return {
    id: u.id,
    email: u.email,
    emailVerified: u.email_verified_at !== null,
    name: u.name,
    avatarUrl: u.avatar_url,
    role: u.role,
    createdAt: u.created_at,
  };
};
export type PublicUser = ReturnType<typeof toPublicUser>;

export const usersRepo = {
  findById: async (id: string, db: Db = pool): Promise<UserRow | undefined> => {
    const { rows } = await db.query<UserRow>(
      "SELECT * FROM users WHERE id = $1",
      [id],
    );
    return rows[0];
  },

  findByEmail: async (
    email: string,
    db: Db = pool,
  ): Promise<UserRow | undefined> => {
    const { rows } = await db.query<UserRow>(
      "SELECT * FROM users WHERE email = $1",
      [email],
    );
    return rows[0];
  },

  create: async (
    input: { email: string; passwordHash: string; name: string },
    db: Db = pool,
  ): Promise<UserRow> => {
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
import { Role } from "@/modules/users/users.repo";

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

export const signAccessToken = (c: AccessClaims): string => {
  return jwt.sign({ sid: c.sessionId, role: c.role }, env.JWT_SECRET, {
    subject: c.userId,
    algorithm: "HS256",
    expiresIn: accessTtlSeconds(),
  });
};

/** Trả về claims, hoặc `null` nếu token sai chữ ký / hết hạn / sai dạng. */
export const verifyAccessToken = (token: string): AccessClaims | null => {
  try {
    // Chỉ định rõ algorithms: chặn tấn công đổi "alg" trong header (vd "none").
    const p = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] });
    if (typeof p === "string" || !p.sub || typeof p.sid !== "string")
      return null;
    if (!Object.values(Role).includes(p.role)) return null;
    return { userId: p.sub, sessionId: p.sid, role: p.role };
  } catch {
    return null;
  }
};

/** Refresh token = "<sessionId>.<secret>". Gắn sessionId vào để tra DB bằng khoá chính. */
export const newRefreshSecret = (): string => {
  return randomToken(32);
};

export const formatRefreshToken = (sessionId: string, secret: string): string => {
  return `${sessionId}.${secret}`;
};

export const parseRefreshToken = (
  token: string,
): { sessionId: string; secret: string } | null => {
  const [sessionId, secret, ...rest] = token.split(".");
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!sessionId || !secret || rest.length > 0 || !uuid.test(sessionId))
    return null;
  return { sessionId, secret };
};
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
  create: async (
    input: {
      userId: string;
      tokenHash: string;
      userAgent?: string;
      ip?: string;
      ttlDays: number;
    },
    db: Db = pool,
  ): Promise<SessionRow> => {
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
export const startSession = async (
  user: Pick<UserRow, "id" | "role">,
  client: ClientInfo,
  db: Db = pool,
): Promise<Tokens> => {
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
};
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
import { ErrorCode, UnauthorizedError } from "@/errors";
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
      new UnauthorizedError("Invalid or expired token", ErrorCode.INVALID_TOKEN),
    );
  req.auth = claims;
  next();
};

/** Dùng trong handler đã qua `requireAuth`, tránh phải viết `req.auth!`. */
export const currentAuth = (req: Request): AccessClaims => {
  if (!req.auth) throw new UnauthorizedError();
  return req.auth;
};

export const clientInfo = (req: Request): ClientInfo => {
  return { userAgent: req.get("user-agent"), ip: req.ip };
};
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
import { ConflictError, ErrorCode, UnauthorizedError } from "@/errors";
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
  register = async (input: RegisterInput, client: ClientInfo) => {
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
        throw new ConflictError("Email already registered", ErrorCode.EMAIL_TAKEN);
      }
      throw err;
    }
  };

  login = async (input: LoginInput, client: ClientInfo) => {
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
        ErrorCode.INVALID_CREDENTIALS,
      );
    return {
      user: toPublicUser(user),
      tokens: await startSession(user, client),
    };
  };
}
```

<a id="p2-b2-auth-routes"></a>

**`src/modules/auth/auth.routes.ts`** · [↑ Hướng dẫn](#p1-b2-13)

```ts
import { Router } from "express";
import { clientInfo } from "@/middleware/auth";
import { loginSchema, registerSchema } from "./auth.schema";
import type { AuthService } from "./auth.service";

export const authRouter = (service: AuthService) => {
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
};
```

<a id="p2-b2-me-service"></a>

**`src/modules/me/me.service.ts`** · [↑ Hướng dẫn](#p1-b2-14)

```ts
import { ErrorCode, NotFoundError } from "@/errors";
import { toPublicUser, usersRepo } from "@/modules/users/users.repo";

export class MeService {
  getProfile = async (userId: string) => {
    const user = await usersRepo.findById(userId);
    // Token còn hạn nhưng user đã bị xoá.
    if (!user) throw new NotFoundError("User not found", ErrorCode.USER_NOT_FOUND);
    return toPublicUser(user);
  };
}
```

<a id="p2-b2-me-routes"></a>

**`src/modules/me/me.routes.ts`** · [↑ Hướng dẫn](#p1-b2-14)

```ts
import { Router } from "express";
import { currentAuth, requireAuth } from "@/middleware/auth";
import type { MeService } from "./me.service";

export const meRouter = (service: MeService) => {
  const r = Router();
  r.use(requireAuth); // mọi route /me đều cần đăng nhập

  r.get("/", async (req, res) => {
    res.json(await service.getProfile(currentAuth(req).userId));
  });

  return r;
};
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

export const createApp = () => {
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
};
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
export const resetDb = async () => {
  await pool.query("TRUNCATE users CASCADE");
};

let seq = 0;
export const registerUser = async (
  app: App,
  overrides: Record<string, string> = {},
) => {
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
};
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
import { ErrorCode } from "@/errors";
import { Role } from "@/modules/users/users.repo";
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
      role: Role.USER,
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
    expect(res.body.error.code).toBe(ErrorCode.EMAIL_TAKEN);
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
    const claims = { sid: "x", role: Role.USER };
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
      expect(res.body.error.code).toBe(ErrorCode.INVALID_TOKEN);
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

Thứ tự viết: `src/errors.ts` → `src/modules/auth/sessions.repo.ts` → `src/modules/auth/session.service.ts` → `src/modules/auth/auth.schema.ts` → `src/modules/auth/auth.routes.ts` → `src/modules/me/me.service.ts` → `src/modules/me/me.routes.ts`

<a id="p2-b3-errors"></a>

**`src/errors.ts`** · [↑ Hướng dẫn](#p1-b3-errors)

```ts
/** Mọi mã lỗi API trả về. Client `switch` theo các giá trị này. */
export enum ErrorCode {
  APP_ERROR = "APP_ERROR",
  VALIDATION_ERROR = "VALIDATION_ERROR",
  INVALID_JSON = "INVALID_JSON",
  INTERNAL_ERROR = "INTERNAL_ERROR",
  NOT_FOUND = "NOT_FOUND",
  BAD_REQUEST = "BAD_REQUEST",
  UNAUTHORIZED = "UNAUTHORIZED",
  FORBIDDEN = "FORBIDDEN",
  CONFLICT = "CONFLICT",
  EMAIL_TAKEN = "EMAIL_TAKEN",
  INVALID_CREDENTIALS = "INVALID_CREDENTIALS",
  INVALID_TOKEN = "INVALID_TOKEN",
  USER_NOT_FOUND = "USER_NOT_FOUND",
  INVALID_REFRESH_TOKEN = "INVALID_REFRESH_TOKEN",
  REFRESH_TOKEN_REUSED = "REFRESH_TOKEN_REUSED",
  SESSION_NOT_FOUND = "SESSION_NOT_FOUND",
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
```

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
  create: async (
    input: {
      userId: string;
      tokenHash: string;
      userAgent?: string;
      ip?: string;
      ttlDays: number;
    },
    db: Db = pool,
  ): Promise<SessionRow> => {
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

  findById: async (id: string): Promise<SessionRow | undefined> => {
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
  rotate: async (input: {
    id: string;
    oldHash: string;
    newHash: string;
    ip?: string;
    ttlDays: number;
  }): Promise<(SessionRow & { role: Role }) | undefined> => {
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
  revoke: async (id: string, userId?: string): Promise<boolean> => {
    const { rowCount } = await pool.query(
      `UPDATE sessions SET revoked_at = now()
        WHERE id = $1 AND ($2::uuid IS NULL OR user_id = $2) AND revoked_at IS NULL`,
      [id, userId ?? null],
    );
    return rowCount === 1;
  },

  /** Thu hồi mọi phiên của user, trừ `exceptId` (thường là thiết bị đang dùng). */
  revokeAllForUser: async (
    userId: string,
    exceptId?: string,
    db: Db = pool,
  ): Promise<number> => {
    const { rowCount } = await db.query(
      `UPDATE sessions SET revoked_at = now()
        WHERE user_id = $1 AND revoked_at IS NULL AND ($2::uuid IS NULL OR id <> $2)`,
      [userId, exceptId ?? null],
    );
    return rowCount ?? 0;
  },

  listActive: async (userId: string): Promise<SessionRow[]> => {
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
import { ErrorCode, UnauthorizedError } from "@/errors";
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
    ErrorCode.INVALID_REFRESH_TOKEN,
  );

/** Tạo 1 phiên mới (1 thiết bị) cho user và cấp cặp token. */
export const startSession = async (
  user: Pick<UserRow, "id" | "role">,
  client: ClientInfo,
  db: Db = pool,
): Promise<Tokens> => {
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
};

/**
 * Đổi refresh token cũ lấy cặp token mới (xoay vòng). Token cũ hết dùng được ngay.
 * Token cũ bị dùng lại = có người khác đang giữ nó -> thu hồi luôn cả phiên.
 */
export const refreshSession = async (
  refreshToken: string,
  client: ClientInfo,
): Promise<Tokens> => {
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
        ErrorCode.REFRESH_TOKEN_REUSED,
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
};

/** Đăng xuất thiết bị đang giữ refresh token này. Token sai/đã thu hồi thì bỏ qua (idempotent). */
export const endSession = async (refreshToken: string): Promise<void> => {
  const parsed = parseRefreshToken(refreshToken);
  if (!parsed) return;
  const session = await sessionsRepo.findById(parsed.sessionId);
  // Phải khớp hash: biết mỗi sessionId (vd lộ qua log) không đủ để đăng xuất người khác.
  if (session && session.token_hash === sha256(parsed.secret)) {
    await sessionsRepo.revoke(session.id);
  }
};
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

export const authRouter = (service: AuthService) => {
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
};
```

<a id="p2-b3-me-service"></a>

**`src/modules/me/me.service.ts`** · [↑ Hướng dẫn](#p1-b3-4)

```ts
import { ErrorCode, NotFoundError } from "@/errors";
import { sessionsRepo } from "@/modules/auth/sessions.repo";
import { toPublicUser, usersRepo } from "@/modules/users/users.repo";

export class MeService {
  getProfile = async (userId: string) => {
    const user = await usersRepo.findById(userId);
    // Token còn hạn nhưng user đã bị xoá.
    if (!user) throw new NotFoundError("User not found", ErrorCode.USER_NOT_FOUND);
    return toPublicUser(user);
  };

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

  revokeOtherSessions = async (userId: string, currentSessionId: string) => {
    return {
      revoked: await sessionsRepo.revokeAllForUser(userId, currentSessionId),
    };
  };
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

export const meRouter = (service: MeService) => {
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
};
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
import { ErrorCode } from "@/errors";
import { Role } from "@/modules/users/users.repo";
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
    expect(reused.body.error.code).toBe(ErrorCode.REFRESH_TOKEN_REUSED);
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
    expect(res.body.error.code).toBe(ErrorCode.INVALID_REFRESH_TOKEN);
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
    expect(payload.role).toBe(Role.ADMIN);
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

Thứ tự viết: `src/errors.ts` → `src/modules/users/users.repo.ts` → `src/modules/me/me.schema.ts` → `src/modules/me/me.service.ts` → `src/modules/me/me.routes.ts`

<a id="p2-b4-errors"></a>

**`src/errors.ts`** · [↑ Hướng dẫn](#p1-b4-errors)

```ts
/** Mọi mã lỗi API trả về. Client `switch` theo các giá trị này. */
export enum ErrorCode {
  APP_ERROR = "APP_ERROR",
  VALIDATION_ERROR = "VALIDATION_ERROR",
  INVALID_JSON = "INVALID_JSON",
  INTERNAL_ERROR = "INTERNAL_ERROR",
  NOT_FOUND = "NOT_FOUND",
  BAD_REQUEST = "BAD_REQUEST",
  UNAUTHORIZED = "UNAUTHORIZED",
  FORBIDDEN = "FORBIDDEN",
  CONFLICT = "CONFLICT",
  EMAIL_TAKEN = "EMAIL_TAKEN",
  INVALID_CREDENTIALS = "INVALID_CREDENTIALS",
  INVALID_TOKEN = "INVALID_TOKEN",
  USER_NOT_FOUND = "USER_NOT_FOUND",
  INVALID_REFRESH_TOKEN = "INVALID_REFRESH_TOKEN",
  REFRESH_TOKEN_REUSED = "REFRESH_TOKEN_REUSED",
  SESSION_NOT_FOUND = "SESSION_NOT_FOUND",
  WRONG_PASSWORD = "WRONG_PASSWORD",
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
```

<a id="p2-b4-users-repo"></a>

**`src/modules/users/users.repo.ts`** · [↑ Hướng dẫn](#p1-b4-1)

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
  password_hash: string;
  name: string;
  avatar_url: string | null;
  role: Role;
  created_at: Date;
  updated_at: Date;
}

/** Dạng trả cho client. Không bao giờ trả password_hash. */
export const toPublicUser = (u: UserRow) => {
  return {
    id: u.id,
    email: u.email,
    emailVerified: u.email_verified_at !== null,
    name: u.name,
    avatarUrl: u.avatar_url,
    role: u.role,
    createdAt: u.created_at,
  };
};
export type PublicUser = ReturnType<typeof toPublicUser>;

export const usersRepo = {
  findById: async (id: string, db: Db = pool): Promise<UserRow | undefined> => {
    const { rows } = await db.query<UserRow>(
      "SELECT * FROM users WHERE id = $1",
      [id],
    );
    return rows[0];
  },

  findByEmail: async (
    email: string,
    db: Db = pool,
  ): Promise<UserRow | undefined> => {
    const { rows } = await db.query<UserRow>(
      "SELECT * FROM users WHERE email = $1",
      [email],
    );
    return rows[0];
  },

  create: async (
    input: { email: string; passwordHash: string; name: string },
    db: Db = pool,
  ): Promise<UserRow> => {
    const { rows } = await db.query<UserRow>(
      "INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3) RETURNING *",
      [input.email, input.passwordHash, input.name],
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
      [
        id,
        input.name ?? null,
        input.avatarUrl !== undefined,
        input.avatarUrl ?? null,
      ],
    );
    return rows[0];
  },

  updatePassword: async (
    id: string,
    passwordHash: string,
    db: Db = pool,
  ): Promise<void> => {
    await db.query(
      "UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1",
      [id, passwordHash],
    );
  },

  /** Xoá hẳn. sessions (và các bảng con sau này) tự xoá theo nhờ ON DELETE CASCADE. */
  delete: async (id: string): Promise<void> => {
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
import { ErrorCode, NotFoundError, UnauthorizedError } from "@/errors";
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
  private getUser = async (userId: string): Promise<UserRow> => {
    const user = await usersRepo.findById(userId);
    // Token còn hạn nhưng user đã bị xoá.
    if (!user) throw new NotFoundError("User not found", ErrorCode.USER_NOT_FOUND);
    return user;
  };

  getProfile = async (userId: string) => {
    return toPublicUser(await this.getUser(userId));
  };

  updateProfile = async (userId: string, input: UpdateProfileInput) => {
    const user = await usersRepo.updateProfile(userId, input);
    if (!user) throw new NotFoundError("User not found", ErrorCode.USER_NOT_FOUND);
    return toPublicUser(user);
  };

  /** Đổi mật khẩu rồi đăng xuất mọi thiết bị khác (phòng trường hợp mật khẩu cũ đã lộ). */
  changePassword = async (
    userId: string,
    currentSessionId: string,
    input: ChangePasswordInput,
  ) => {
    const user = await this.getUser(userId);
    if (!(await verifyPassword(input.currentPassword, user.password_hash))) {
      throw new UnauthorizedError(
        "Current password is incorrect",
        ErrorCode.WRONG_PASSWORD,
      );
    }
    const hash = await hashPassword(input.newPassword);
    await withTransaction(async (tx) => {
      await usersRepo.updatePassword(userId, hash, tx);
      await sessionsRepo.revokeAllForUser(userId, currentSessionId, tx);
    });
  };

  /** Xoá tài khoản. Bắt nhập lại mật khẩu: ai cầm được access token cũng không xoá được. */
  deleteAccount = async (userId: string, input: DeleteAccountInput) => {
    const user = await this.getUser(userId);
    if (!(await verifyPassword(input.password, user.password_hash))) {
      throw new UnauthorizedError("Password is incorrect", ErrorCode.WRONG_PASSWORD);
    }
    await usersRepo.delete(userId);
  };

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

  revokeOtherSessions = async (userId: string, currentSessionId: string) => {
    return {
      revoked: await sessionsRepo.revokeAllForUser(userId, currentSessionId),
    };
  };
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
};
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
import { ErrorCode } from "@/errors";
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
    expect(res.body.error.code).toBe(ErrorCode.WRONG_PASSWORD);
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
MAIL_FROM="Rian <no-reply@rian.tech>"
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
  MAIL_FROM: z.string().default("Rian <no-reply@rian.tech>"),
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
/** Mọi mã lỗi API trả về. Client `switch` theo các giá trị này. */
export enum ErrorCode {
  APP_ERROR = "APP_ERROR",
  VALIDATION_ERROR = "VALIDATION_ERROR",
  INVALID_JSON = "INVALID_JSON",
  INTERNAL_ERROR = "INTERNAL_ERROR",
  NOT_FOUND = "NOT_FOUND",
  BAD_REQUEST = "BAD_REQUEST",
  UNAUTHORIZED = "UNAUTHORIZED",
  FORBIDDEN = "FORBIDDEN",
  CONFLICT = "CONFLICT",
  EMAIL_TAKEN = "EMAIL_TAKEN",
  INVALID_CREDENTIALS = "INVALID_CREDENTIALS",
  INVALID_TOKEN = "INVALID_TOKEN",
  USER_NOT_FOUND = "USER_NOT_FOUND",
  INVALID_REFRESH_TOKEN = "INVALID_REFRESH_TOKEN",
  REFRESH_TOKEN_REUSED = "REFRESH_TOKEN_REUSED",
  SESSION_NOT_FOUND = "SESSION_NOT_FOUND",
  WRONG_PASSWORD = "WRONG_PASSWORD",
  TOO_MANY_REQUESTS = "TOO_MANY_REQUESTS",
  EMAIL_ALREADY_VERIFIED = "EMAIL_ALREADY_VERIFIED",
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
  send: (msg: MailMessage) => Promise<void>;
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

  send = async (msg: MailMessage): Promise<void> => {
    await this.transport.sendMail({ from: env.MAIL_FROM, ...msg });
  };
}
```

<a id="p2-b5-emails"></a>

**`src/modules/auth/emails.ts`** · [↑ Hướng dẫn](#p1-b5-4)

```ts
import { env } from "@/config/env";
import type { MailMessage } from "@/lib/mailer";

const link = (path: string, token: string) =>
  `${env.APP_URL}${path}?token=${token}`;

export const verifyEmailMessage = (
  to: string,
  name: string,
  token: string,
): MailMessage => {
  const url = link("/verify-email", token);
  return {
    to,
    subject: "Xác minh email của bạn",
    text: `Chào ${name},\n\nBấm link sau để xác minh email (hết hạn sau 24 giờ):\n${url}\n\nNếu bạn không đăng ký, hãy bỏ qua email này.`,
  };
};

export const resetPasswordMessage = (
  to: string,
  name: string,
  token: string,
): MailMessage => {
  const url = link("/reset-password", token);
  return {
    to,
    subject: "Đặt lại mật khẩu",
    text: `Chào ${name},\n\nBấm link sau để đặt mật khẩu mới (hết hạn sau 30 phút):\n${url}\n\nNếu bạn không yêu cầu, hãy bỏ qua email này. Mật khẩu hiện tại vẫn giữ nguyên.`,
  };
};
```

<a id="p2-b5-user-tokens-repo"></a>

**`src/modules/auth/user-tokens.repo.ts`** · [↑ Hướng dẫn](#p1-b5-5)

```ts
import { type Db, pool } from "@/db/pool";

export enum TokenPurpose {
  VERIFY_EMAIL = "verify_email",
  RESET_PASSWORD = "reset_password",
}

export const userTokensRepo = {
  create: async (
    input: {
      userId: string;
      purpose: TokenPurpose;
      tokenHash: string;
      ttlMinutes: number;
    },
    db: Db = pool,
  ): Promise<void> => {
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
  consume: async (
    tokenHash: string,
    purpose: TokenPurpose,
    db: Db = pool,
  ): Promise<string | undefined> => {
    const { rows } = await db.query<{ user_id: string }>(
      `UPDATE user_tokens SET used_at = now()
        WHERE token_hash = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > now()
       RETURNING user_id`,
      [tokenHash, purpose],
    );
    return rows[0]?.user_id;
  },

  /** Huỷ mọi token chưa dùng của user (vd: gửi link mới thì link cũ hết hiệu lực). */
  invalidateAll: async (
    userId: string,
    purpose: TokenPurpose,
    db: Db = pool,
  ): Promise<void> => {
    await db.query(
      "UPDATE user_tokens SET used_at = now() WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL",
      [userId, purpose],
    );
  },

  /** Lần tạo token gần nhất, để chặn bấm "gửi lại" liên tục. */
  lastCreatedAt: async (
    userId: string,
    purpose: TokenPurpose,
  ): Promise<Date | undefined> => {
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

export enum Role {
  USER = "user",
  ADMIN = "admin",
}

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
export const toPublicUser = (u: UserRow) => {
  return {
    id: u.id,
    email: u.email,
    emailVerified: u.email_verified_at !== null,
    name: u.name,
    avatarUrl: u.avatar_url,
    role: u.role,
    createdAt: u.created_at,
  };
};
export type PublicUser = ReturnType<typeof toPublicUser>;

export const usersRepo = {
  findById: async (id: string, db: Db = pool): Promise<UserRow | undefined> => {
    const { rows } = await db.query<UserRow>(
      "SELECT * FROM users WHERE id = $1",
      [id],
    );
    return rows[0];
  },

  findByEmail: async (
    email: string,
    db: Db = pool,
  ): Promise<UserRow | undefined> => {
    const { rows } = await db.query<UserRow>(
      "SELECT * FROM users WHERE email = $1",
      [email],
    );
    return rows[0];
  },

  create: async (
    input: { email: string; passwordHash: string; name: string },
    db: Db = pool,
  ): Promise<UserRow> => {
    const { rows } = await db.query<UserRow>(
      "INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3) RETURNING *",
      [input.email, input.passwordHash, input.name],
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
      [
        id,
        input.name ?? null,
        input.avatarUrl !== undefined,
        input.avatarUrl ?? null,
      ],
    );
    return rows[0];
  },

  updatePassword: async (
    id: string,
    passwordHash: string,
    db: Db = pool,
  ): Promise<void> => {
    await db.query(
      "UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1",
      [id, passwordHash],
    );
  },

  /** Gọi nhiều lần không sao: đã xác minh rồi thì giữ nguyên thời điểm cũ. */
  markEmailVerified: async (id: string, db: Db = pool): Promise<void> => {
    await db.query(
      "UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()), updated_at = now() WHERE id = $1",
      [id],
    );
  },

  /** Xoá hẳn. sessions (và các bảng con sau này) tự xoá theo nhờ ON DELETE CASCADE. */
  delete: async (id: string): Promise<void> => {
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
  ErrorCode,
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
import { TokenPurpose, userTokensRepo } from "./user-tokens.repo";

const PG_UNIQUE_VIOLATION = "23505";
const VERIFY_TTL_MINUTES = 24 * 60;
const RESET_TTL_MINUTES = 30;
const RESEND_COOLDOWN_MS = 60_000;

export interface AuthDeps {
  mailer: Mailer;
}

export class AuthService {
  constructor(private readonly deps: AuthDeps) {}

  register = async (input: RegisterInput, client: ClientInfo) => {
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
        throw new ConflictError("Email already registered", ErrorCode.EMAIL_TAKEN);
      }
      throw err;
    }
    await this.sendVerification(user);
    return {
      user: toPublicUser(user),
      tokens: await startSession(user, client),
    };
  };

  login = async (input: LoginInput, client: ClientInfo) => {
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
        ErrorCode.INVALID_CREDENTIALS,
      );
    return {
      user: toPublicUser(user),
      tokens: await startSession(user, client),
    };
  };

  // ---------- Xác minh email ----------

  verifyEmail = async (token: string) => {
    const userId = await userTokensRepo.consume(sha256(token), TokenPurpose.VERIFY_EMAIL);
    if (!userId)
      throw new BadRequestError("Invalid or expired link", ErrorCode.INVALID_TOKEN);
    await usersRepo.markEmailVerified(userId);
  };

  resendVerification = async (userId: string) => {
    const user = await usersRepo.findById(userId);
    if (!user) throw new UnauthorizedError();
    if (user.email_verified_at) {
      throw new BadRequestError(
        "Email already verified",
        ErrorCode.EMAIL_ALREADY_VERIFIED,
      );
    }
    const last = await userTokensRepo.lastCreatedAt(userId, TokenPurpose.VERIFY_EMAIL);
    if (last && Date.now() - last.getTime() < RESEND_COOLDOWN_MS) {
      throw new TooManyRequestsError(
        "Please wait before requesting another email",
      );
    }
    await this.sendVerification(user);
  };

  private sendVerification = async (user: UserRow) => {
    const token = randomToken();
    await withTransaction(async (tx) => {
      await userTokensRepo.invalidateAll(user.id, TokenPurpose.VERIFY_EMAIL, tx); // link cũ hết hiệu lực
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
      if (!userId)
        throw new BadRequestError("Invalid or expired link", ErrorCode.INVALID_TOKEN);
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

export const authRouter = (service: AuthService) => {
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
};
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

export const createApp = (overrides: Partial<AppDeps> = {}) => {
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
};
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

export const testApp = () => {
  const mailer = new FakeMailer();
  return { app: createApp({ mailer }), mailer };
};

/** Xoá sạch dữ liệu giữa các test. CASCADE xoá luôn bảng con. */
export const resetDb = async () => {
  await pool.query("TRUNCATE users CASCADE");
};

let seq = 0;
export const registerUser = async (
  app: App,
  overrides: Record<string, string> = {},
) => {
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
};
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
import { ErrorCode } from "@/errors";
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
    expect(again.body.error.code).toBe(ErrorCode.INVALID_TOKEN);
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
    expect(res.body.error.code).toBe(ErrorCode.EMAIL_ALREADY_VERIFIED);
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

Thứ tự viết: `src/errors.ts` → `.env.example` → `src/config/env.ts` → `src/middleware/auth.ts` → `src/middleware/rate-limit.ts` → `src/modules/users/users.repo.ts` → `src/modules/admin/admin.routes.ts` → `src/modules/auth/auth.routes.ts` → `src/app.ts`

<a id="p2-b6-errors"></a>

**`src/errors.ts`** · [↑ Hướng dẫn](#p1-b6-errors)

```ts
/** Mọi mã lỗi API trả về. Client `switch` theo các giá trị này. */
export enum ErrorCode {
  APP_ERROR = "APP_ERROR",
  VALIDATION_ERROR = "VALIDATION_ERROR",
  INVALID_JSON = "INVALID_JSON",
  INTERNAL_ERROR = "INTERNAL_ERROR",
  NOT_FOUND = "NOT_FOUND",
  BAD_REQUEST = "BAD_REQUEST",
  UNAUTHORIZED = "UNAUTHORIZED",
  FORBIDDEN = "FORBIDDEN",
  CONFLICT = "CONFLICT",
  EMAIL_TAKEN = "EMAIL_TAKEN",
  INVALID_CREDENTIALS = "INVALID_CREDENTIALS",
  INVALID_TOKEN = "INVALID_TOKEN",
  USER_NOT_FOUND = "USER_NOT_FOUND",
  INVALID_REFRESH_TOKEN = "INVALID_REFRESH_TOKEN",
  REFRESH_TOKEN_REUSED = "REFRESH_TOKEN_REUSED",
  SESSION_NOT_FOUND = "SESSION_NOT_FOUND",
  WRONG_PASSWORD = "WRONG_PASSWORD",
  TOO_MANY_REQUESTS = "TOO_MANY_REQUESTS",
  EMAIL_ALREADY_VERIFIED = "EMAIL_ALREADY_VERIFIED",
  CANNOT_CHANGE_OWN_ROLE = "CANNOT_CHANGE_OWN_ROLE",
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
MAIL_FROM="Rian <no-reply@rian.tech>"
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
  MAIL_FROM: z.string().default("Rian <no-reply@rian.tech>"),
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
import { ErrorCode, ForbiddenError, UnauthorizedError } from "@/errors";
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
      new UnauthorizedError("Invalid or expired token", ErrorCode.INVALID_TOKEN),
    );
  req.auth = claims;
  next();
};

/** Đặt sau `requireAuth`. Role lấy từ access token (role đổi thì có hiệu lực sau lần refresh tới). */
export const requireRole = (...roles: Role[]): RequestHandler => {
  return (req, _res, next) => {
    if (!req.auth) return next(new UnauthorizedError());
    if (!roles.includes(req.auth.role))
      return next(new ForbiddenError("Insufficient role"));
    next();
  };
};

/** Dùng trong handler đã qua `requireAuth`, tránh phải viết `req.auth!`. */
export const currentAuth = (req: Request): AccessClaims => {
  if (!req.auth) throw new UnauthorizedError();
  return req.auth;
};

export const clientInfo = (req: Request): ClientInfo => {
  return { userAgent: req.get("user-agent"), ip: req.ip };
};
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
export const authRateLimit = (max: number) => {
  return rateLimit({
    windowMs: 15 * 60_000,
    limit: max,
    standardHeaders: "draft-8", // trả header RateLimit-* cho client biết còn bao nhiêu lượt
    legacyHeaders: false,
    // Mặc định trả text; chuyển sang errorHandler để mọi lỗi cùng 1 dạng JSON.
    handler: (_req, _res, next) =>
      next(new TooManyRequestsError("Too many attempts, try again later")),
  });
};
```

<a id="p2-b6-users-repo"></a>

**`src/modules/users/users.repo.ts`** · [↑ Hướng dẫn](#p1-b6-5)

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
  password_hash: string;
  name: string;
  avatar_url: string | null;
  role: Role;
  created_at: Date;
  updated_at: Date;
}

/** Dạng trả cho client. Không bao giờ trả password_hash. */
export const toPublicUser = (u: UserRow) => {
  return {
    id: u.id,
    email: u.email,
    emailVerified: u.email_verified_at !== null,
    name: u.name,
    avatarUrl: u.avatar_url,
    role: u.role,
    createdAt: u.created_at,
  };
};
export type PublicUser = ReturnType<typeof toPublicUser>;

export const usersRepo = {
  findById: async (id: string, db: Db = pool): Promise<UserRow | undefined> => {
    const { rows } = await db.query<UserRow>(
      "SELECT * FROM users WHERE id = $1",
      [id],
    );
    return rows[0];
  },

  findByEmail: async (
    email: string,
    db: Db = pool,
  ): Promise<UserRow | undefined> => {
    const { rows } = await db.query<UserRow>(
      "SELECT * FROM users WHERE email = $1",
      [email],
    );
    return rows[0];
  },

  create: async (
    input: { email: string; passwordHash: string; name: string },
    db: Db = pool,
  ): Promise<UserRow> => {
    const { rows } = await db.query<UserRow>(
      "INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3) RETURNING *",
      [input.email, input.passwordHash, input.name],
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
      [
        id,
        input.name ?? null,
        input.avatarUrl !== undefined,
        input.avatarUrl ?? null,
      ],
    );
    return rows[0];
  },

  updatePassword: async (
    id: string,
    passwordHash: string,
    db: Db = pool,
  ): Promise<void> => {
    await db.query(
      "UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1",
      [id, passwordHash],
    );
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
      pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM users WHERE ${where}`,
        [input.q ?? null],
      ),
    ]);
    return { items: items.rows, total: total.rows[0]?.n ?? 0 };
  },

  /** Xoá hẳn. sessions (và các bảng con sau này) tự xoá theo nhờ ON DELETE CASCADE. */
  delete: async (id: string): Promise<void> => {
    await pool.query("DELETE FROM users WHERE id = $1", [id]);
  },
};
```

<a id="p2-b6-admin-routes"></a>

**`src/modules/admin/admin.routes.ts`** · [↑ Hướng dẫn](#p1-b6-6)

```ts
import { Router } from "express";
import { z } from "zod";
import { BadRequestError, ErrorCode, NotFoundError } from "@/errors";
import { currentAuth, requireAuth, requireRole } from "@/middleware/auth";
import { Role, toPublicUser, usersRepo } from "@/modules/users/users.repo";

const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  q: z.string().trim().min(1).max(100).optional(),
});
const idParam = z.object({ id: z.uuid() });
const roleBody = z.object({ role: z.enum(Role) });

export const adminRouter = () => {
  const r = Router();
  r.use(requireAuth, requireRole(Role.ADMIN));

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
        ErrorCode.CANNOT_CHANGE_OWN_ROLE,
      );
    }
    const user = await usersRepo.setRole(id, role);
    if (!user) throw new NotFoundError("User not found", ErrorCode.USER_NOT_FOUND);
    res.json(toPublicUser(user));
  });

  return r;
};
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

export const authRouter = (
  service: AuthService,
  opts: { rateLimitMax: number },
) => {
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
};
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

export const createApp = (overrides: Partial<AppDeps> = {}) => {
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
};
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

export const testApp = (overrides: Partial<AppDeps> = {}) => {
  const mailer = new FakeMailer();
  return { app: createApp({ mailer, ...overrides }), mailer };
};

/** Xoá sạch dữ liệu giữa các test. CASCADE xoá luôn bảng con. */
export const resetDb = async () => {
  await pool.query("TRUNCATE users CASCADE");
};

let seq = 0;
export const registerUser = async (
  app: App,
  overrides: Record<string, string> = {},
) => {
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
};

/** Cấp quyền admin trực tiếp trong DB rồi refresh để access token mang role mới. */
export const makeAdmin = async (
  app: App,
  u: Awaited<ReturnType<typeof registerUser>>,
) => {
  await pool.query("UPDATE users SET role = 'admin' WHERE id = $1", [
    u.user.id,
  ]);
  const res = await request(app)
    .post("/api/auth/refresh")
    .send({ refreshToken: u.tokens.refreshToken });
  return `Bearer ${res.body.tokens.accessToken}`;
};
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
import { ErrorCode } from "@/errors";
import { Role } from "@/modules/users/users.repo";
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
      .send({ role: Role.ADMIN });
    expect(ok.body.role).toBe(Role.ADMIN);
    const self = await request(app)
      .patch(`/api/admin/users/${admin.user.id}/role`)
      .set("Authorization", bearer)
      .send({ role: Role.USER });
    expect(self.body.error.code).toBe(ErrorCode.CANNOT_CHANGE_OWN_ROLE);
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
    expect(res.body.error.code).toBe(ErrorCode.TOO_MANY_REQUESTS);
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
