# Phase 1 — Setup + giá vàng thế giới

[← README](README.md) · **Phase 1** · [Phase 2: Giá VN, cache, tự cập nhật →](02-GIA-VN-CACHE-TU-DONG.md)

Phase này dựng **khung chung** của cả hệ thống: server, `BaseSource` (khung cho mọi nguồn giá) và xoay nguồn khi nguồn sập. Xong phase này thì `GET /api/prices/world` đã trả giá thật. Các phase sau chỉ thêm nguồn, cache và DB vào khung này.

| Bước | Nội dung | Hướng dẫn | Đáp án |
| --- | --- | --- | --- |
| 0 | **Setup project** (config, thư viện, DB) | [Phần 0](#buoc-0) | |
| 1 | Khung server | [P1](#p1-b1) | [P2](#p2-b1) |
| 2 | Core `BaseSource` + 1 nguồn | [P1](#p1-b2) | [P2](#p2-b2) |
| 3 | Xoay nguồn (fallback) | [P1](#p1-b3) | [P2](#p2-b3) |
| | Lỗi hay gặp | [Xem](#loi-hay-gap) | |

**Kết quả của phase:**

| Route | Trả về |
| --- | --- |
| `GET /health` | `{ status: "ok", uptime }` |
| `GET /api/prices/world` | Giá XAU/USD từ nguồn đầu tiên còn sống (gold-api.com → Yahoo → vang.today). Sập hết → `503 SOURCES_UNAVAILABLE` |

---

<a id="buoc-0"></a>

# PHẦN 0. SETUP PROJECT (làm một lần)

Cần có: Node ≥ 22, pnpm, Docker. Kiểm tra: `node -v`, `pnpm -v`, `docker compose version`.

### 0.1. Tạo thư mục

```bash
mkdir -p gold-price-server/{src,tests,migrations} && cd gold-price-server && git init
```

> **Không chạy `pnpm init`.** Lệnh đó tạo `package.json` mặc định (`"main": "index.js"`, `"test": "echo Error..."`, không có `dev`/`build`/`check`). Tạo `package.json` bằng tay theo 0.2.

### 0.2. Tạo các file config ở gốc project

| File | Để làm gì |
| --- | --- |
| `package.json` | Các lệnh `dev`, `build`, `test`, `check`... |
| `pnpm-workspace.yaml` | Cho phép `esbuild` chạy script cài đặt (`tsx` và `vitest` cần nó) |
| `tsconfig.json` | TS strict + alias `@/` → `src/` (viết `import ... from "@/errors"`) |
| `tsconfig.build.json` | Build `src/` ra `dist/`; `tsc-alias` đổi `@/` thành đường dẫn tương đối |
| `biome.json` | Format + lint (thay cho Prettier + ESLint) |
| `vitest.config.mts` | Alias `@/` cho test, đặt env cho test (log tắt, DB test riêng) |
| `docker-compose.yml` | Postgres cổng **5433** (5432 đã bị `mini-app-server` chiếm). Chỉ cần từ bước 7 |
| `.env.example` | Mẫu biến môi trường, copy ra `.env` |
| `.gitignore` | Bỏ `node_modules`, `dist`, `.env` |

**`package.json`** (chưa có dependencies, bước 0.3 sẽ tự thêm)

`packageManager` ghi version pnpm của bạn (`pnpm -v`). CI và Docker ở bước 8 ([Deploy](README.md#deploy)) dùng đúng version này. **Phải có trước khi chạy `pnpm add`**: pnpm 12 ghi field này vào `pnpm-lock.yaml`, thêm sau thì CI báo lockfile lệch.

```json
{
  "name": "gold-price-server",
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
  '@scarf/scarf': false
  esbuild: true
```

**`tsconfig.json`**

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

**`tsconfig.build.json`**

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": { "noEmit": false, "outDir": "dist", "rootDir": "src", "sourceMap": true },
  "include": ["src"]
}
```

**`biome.json`**

```json
{
  "$schema": "https://biomejs.dev/schemas/2.6.4/schema.json",
  "vcs": { "enabled": false },
  "files": { "includes": ["src/**", "tests/**", "*.json", "*.ts", "*.mts"] },
  "formatter": { "enabled": true, "indentStyle": "space", "indentWidth": 2, "lineWidth": 100 },
  "linter": { "enabled": true, "rules": { "preset": "recommended" } },
  "javascript": { "formatter": { "quoteStyle": "double", "semicolons": "always" } },
  "assist": { "actions": { "source": { "organizeImports": "on" } } }
}
```

**`vitest.config.mts`**

```ts
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(path.dirname(fileURLToPath(import.meta.url)), "src") } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    env: {
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      DATABASE_URL: "postgres://app:app@localhost:5433/gold_test",
    },
  },
});
```

**`docker-compose.yml`**

```yaml
services:
  db:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: app
      POSTGRES_PASSWORD: app
      POSTGRES_DB: gold
    ports:
      - "5433:5432" # 5432 đã dùng cho mini-app-server
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U app -d gold"]
      interval: 5s
      timeout: 3s
      retries: 10

volumes:
  pgdata:
```

**`.env.example`** (bản đầy đủ. Mỗi bước ở Phần 2 chỉ dùng tới những biến của bước đó)

```bash
NODE_ENV=development
PORT=3000
LOG_LEVEL=debug
CORS_ORIGIN=*
SOURCE_TIMEOUT_MS=5000
CACHE_TTL_MINUTES=60
DATABASE_URL=postgres://app:app@localhost:5433/gold
```

**`.gitignore`**

```
node_modules
dist
.env
```

### 0.3. Cài thư viện

Chạy **1 lệnh này** là đủ thư viện cho mọi bước (1 → 8). Copy cả khối, dán vào terminal ở gốc project:

```bash
pnpm add express@^5 helmet cors pino zod pg \
&& pnpm add -D typescript@^7 tsx tsc-alias vitest supertest @biomejs/biome@2.6.4 \
  @types/express @types/cors @types/node@^22 @types/supertest @types/pg pino-pretty \
&& cp -n .env.example .env \
&& pnpm exec tsx -v && pnpm exec vitest -v && pnpm exec tsc -v
```

Cuối lệnh in ra version của `tsx`, `vitest`, `tsc` là đã cài đủ. `cp -n` không ghi đè `.env` nếu đã có.

| Thư viện | Nhóm | Dùng cho |
| --- | --- | --- |
| `express`, `helmet`, `cors` | dep | HTTP server + header bảo mật + CORS cho web |
| `zod` | dep | Kiểm tra env, params, và **dữ liệu trả về từ nguồn giá** |
| `pino` | dep | Log |
| `pg` | dep | Postgres (bước 7) |
| `typescript`, `tsc-alias` | dev | `pnpm typecheck`, `pnpm build` |
| `tsx` | dev | `pnpm dev` (chạy TS trực tiếp) |
| `vitest`, `supertest` | dev | `pnpm test` (gọi API mà không cần mở cổng) |
| `@biomejs/biome` | dev | `pnpm check` (format + lint) |
| `@types/*` | dev | Kiểu cho TS |
| `pino-pretty` | dev | Log có màu khi `NODE_ENV=development`. Prod không cài nên prod **phải** đặt `NODE_ENV=production` |

> **Lỡ `pnpm init` hoặc cài lẫn vào `dependencies`?** Thay `package.json` bằng bản ở 0.2 rồi chạy lại lệnh trên. pnpm tự xếp lại đúng nhóm.

### 0.4. Bật Postgres (cần từ bước 7, bật luôn cũng được)

```bash
docker compose up -d db
docker compose exec db psql -U app -d gold -c "CREATE DATABASE gold_test;"
```

### 0.5. Kiểm tra setup

Chưa có code nên chỉ chạy được `pnpm check` (phải in `Checked ... files`, không lỗi). `pnpm test` lúc này đỏ với `No test files found, exiting with code 1`: vẫn đúng, vitest đã cài, chỉ là chưa có test (khác với `command not found` là chưa cài). Làm xong bước 1 thì cả 4 lệnh `check`, `typecheck`, `test`, `build` phải xanh.

---

# PHẦN 1. HƯỚNG DẪN TỰ LÀM

Phần này **không có code đáp án**, chỉ mô tả. Mỗi file mở đầu bằng **File này để làm gì**. Mỗi hàm ghi `tên(tham số) → kiểu trả về`, rồi **Để làm gì** (dùng ở route / bước nào) và **Làm thế nào** (từng bước, gọi hàm nào). Viết file theo đúng thứ tự trong guide: file bị import viết trước, nên viết tới đâu chạy `pnpm typecheck` tới đó được. Bí quá thì mở Phần 2 cùng bước (link **→ Code mẫu** ở đầu mỗi bước).

**Quy ước code:** mọi hàm viết dạng arrow function (`const f = () => {}`, method trong object `f: () => {}`, method trong class `f = () => {}`); giá trị chuỗi dùng ở nhiều chỗ khai báo bằng `enum`.

<a id="p1-b1"></a>

## Bước 1. Khung server

[→ Code mẫu bước 1](#p2-b1)

**Mục tiêu:** chạy `pnpm dev` thì server nghe ở cổng 3000 và trả lời được 2 kiểu request:

- `GET /health` → `200 { "status": "ok", "uptime": 12.34 }`.
- Route không tồn tại, ví dụ `GET /khong-co` → `404 { "error": { "code": "NOT_FOUND", "message": "Route GET /khong-co not found" } }`.

Chưa có giá vàng. Bước này dựng **khung**: đọc config, ghi log, gom mọi lỗi về 1 dạng JSON. Bước 2, 3 chỉ gắn thêm route vào khung này.

**Khái niệm dùng trong bước này:**

- **Biến môi trường (env):** config đặt ngoài code (cổng, mức log...), đọc qua `process.env`. Dev để trong file `.env`; server thật đặt trong Docker / hệ điều hành. Mọi giá trị env đều là **chuỗi**.
- **zod:** thư viện kiểm tra dữ liệu. Khai báo "dữ liệu phải có dạng này" (gọi là _schema_), rồi `schema.parse(x)`: đúng thì trả dữ liệu đã đúng kiểu, sai thì ném `ZodError`.
- **Middleware:** hàm Express chạy lần lượt cho mỗi request, theo đúng thứ tự `app.use(...)`. Mỗi cái làm 1 việc (thêm header, kiểm tra...) rồi gọi `next()` để chuyển cho cái sau.
- **Error middleware:** middleware đặc biệt có **4 tham số** `(err, req, res, next)`. Chỗ nào gọi `next(err)` hoặc ném lỗi thì Express nhảy thẳng tới đây.
- **CORS:** trình duyệt chặn web ở domain A gọi API ở domain B, trừ khi API trả header cho phép. Middleware `cors` lo việc đó.
- **Arrow function:** cách viết hàm của ES6: `const add = (a: number, b: number) => a + b` thay cho `function add(a, b) { return a + b; }`. Cả guide dùng kiểu này.
- **Enum:** tập hợp các giá trị cố định có tên, ví dụ `enum ErrorCode { NOT_FOUND = "NOT_FOUND" }`. Viết `ErrorCode.NOT_FOUND` thay vì gõ chuỗi `"NOT_FOUND"` ở nhiều nơi: gõ sai tên thì TS báo lỗi ngay, còn gõ sai chuỗi thì không ai phát hiện.

**Luồng chạy của 1 request:**

```
request → helmet → cors → healthRouter ──(khớp /health)──→ 200 JSON
                              └─(không khớp)→ notFoundHandler → next(NotFoundError) → errorHandler → 404 JSON
```

**Luồng khởi động (`pnpm dev` → `src/server.ts`):** đọc env (sai thì thoát ngay) → `createApp().listen(PORT)` → chờ `SIGTERM`/`SIGINT` để tắt êm.

**`.env.example` ở bước này** chỉ cần 4 biến (bản đầy đủ ở 0.2 vẫn chạy được, biến thừa bị bỏ qua):

| Biến          | Giá trị dev   | Ý nghĩa                                                                      |
| ------------- | ------------- | ---------------------------------------------------------------------------- |
| `NODE_ENV`    | `development` | Bật log có màu (`pino-pretty`)                                               |
| `PORT`        | `3000`        | Cổng server nghe                                                             |
| `LOG_LEVEL`   | `debug`       | Mức log thấp nhất được in                                                    |
| `CORS_ORIGIN` | `*`           | Domain được gọi API từ trình duyệt. Nhiều domain thì cách nhau bằng dấu phẩy |

### 1.1. `src/config/env.ts`: `export const env`

**File này để làm gì:** đọc `process.env` **1 lần** lúc khởi động, kiểm tra từng biến, đổi sang đúng kiểu (ví dụ `PORT` từ chuỗi `"3000"` thành số `3000`). File khác chỉ `import { env } from "@/config/env"`, không ai đọc thẳng `process.env` nữa.

**`export const env`** → `{ NODE_ENV, PORT, LOG_LEVEL, CORS_ORIGIN }`

- **Để làm gì:** ví dụ `.env` có `PORT=3000` thì `env.PORT` là số `3000`, dùng thẳng trong `listen(env.PORT)`. `.env` ghi sai `PORT=abc` → server **không khởi động**, in lỗi rõ ràng ngay (gọi là _fail fast_), thay vì chạy được rồi lỗi lúc có request.
- **Làm thế nào:**
  1. `import { z } from "zod"`.
  2. Khai báo `const schema = z.object({ ... })`, mỗi biến 1 dòng, đều có `.default(...)` để không có trong `.env` vẫn chạy:
     - `NODE_ENV: z.enum(["development", "test", "production"]).default("development")`: chỉ nhận 1 trong 3 giá trị.
     - `PORT: z.coerce.number().int().positive().default(3000)`: `coerce` = ép chuỗi `"3000"` sang số trước khi kiểm tra.
     - `LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info")`: các mức log của pino, `silent` = không in gì.
     - `CORS_ORIGIN: z.string().default("*")`.
  3. `const parsed = schema.safeParse(process.env)`. `safeParse` không ném lỗi như `parse`, mà trả `{ success: true, data }` hoặc `{ success: false, error }`.
  4. `if (!parsed.success)`: `console.error("Invalid environment variables:", z.prettifyError(parsed.error))` rồi `process.exit(1)`. Dùng `console` chứ không dùng `logger`, vì logger lại cần `env`.
  5. `export const env = parsed.data`.

### 1.2. `src/config/logger.ts`: `export const logger`

**File này để làm gì:** ghi log cho cả app (server đã chạy, nguồn giá nào lỗi...). Dùng thư viện `pino` thay `console.log`: có mức log, và log ra JSON để máy đọc được trên server thật.

**`export const logger`** → instance `pino`

- **Để làm gì:** nơi khác gọi `logger.info("Server listening on :3000")`, `logger.warn(...)`, `logger.error({ err }, "...")`. Dev thấy log có màu dễ đọc; test (`LOG_LEVEL=silent`, đã đặt trong `vitest.config.mts`) thì không in gì.
- **Làm thế nào:** `pino({ level: env.LOG_LEVEL, ...transport })`, trong đó:
  - `NODE_ENV === "development"` → trải thêm `{ transport: { target: "pino-pretty", options: { colorize: true } } }`: in có màu.
  - Môi trường khác → trải `{}`: log JSON thuần (nhanh hơn, máy đọc dễ). `pino-pretty` chỉ cài ở devDependencies, nên production **phải** đặt `NODE_ENV=production`.

### 1.3. `src/errors.ts`: `ErrorCode`, `AppError`, `NotFoundError`

**File này để làm gì:** định nghĩa các lỗi "biết trước" (không tìm thấy, nguồn giá sập...). Mỗi lỗi mang sẵn HTTP status và `code`. Code nghiệp vụ chỉ cần `throw`, không tự `res.status(...)`; `errorHandler` (1.4) đọc lỗi rồi trả JSON.

**`export enum ErrorCode`**

- **Để làm gì:** **1 chỗ duy nhất** liệt kê mọi mã lỗi trả cho client (`error.code` trong JSON). Web `switch` theo mã này. Trong code luôn viết `ErrorCode.NOT_FOUND`, không gõ chuỗi `"NOT_FOUND"`: gõ sai tên enum thì TS báo lỗi ngay, gõ sai chuỗi thì client nhận mã lạ mà không ai biết.
- **Làm thế nào:** khai báo **đầu file** (enum không dùng được trước dòng khai báo), mỗi phần tử key = value:

  ```ts
  export enum ErrorCode {
    APP_ERROR = "APP_ERROR",
    NOT_FOUND = "NOT_FOUND",
    VALIDATION_ERROR = "VALIDATION_ERROR",
    INTERNAL_ERROR = "INTERNAL_ERROR",
  }
  ```

  Giá trị vẫn là chuỗi, nên JSON trả về vẫn là `"code": "NOT_FOUND"`. Bước nào cần mã mới thì thêm phần tử vào enum này (bước 3 thêm `SOURCES_UNAVAILABLE`).

**`export class AppError extends Error`**

- **Để làm gì:** lớp cha của mọi lỗi biết trước. Ví dụ bước 3: `throw new AllSourcesFailedError([...])` (lớp con, mang `ErrorCode.SOURCES_UNAVAILABLE`) → client nhận `503 { error: { code: "SOURCES_UNAVAILABLE", ... } }`.
- **Làm thế nào:**
  1. Constructor nhận 4 tham số, khai báo dạng _parameter properties_ (thêm `public readonly` ngay trong tham số = TS tự tạo field và gán, khỏi viết `this.x = x`):

     ```ts
     constructor(
       public readonly statusCode: number,
       message: string,
       public readonly code: ErrorCode = ErrorCode.APP_ERROR,
       public readonly details?: unknown,
     ) { ... }
     ```

  2. Trong thân: `super(message)` (gọi constructor của `Error`), rồi `this.name = new.target.name`. `new.target` là lớp đang được `new`, nên log hiện đúng `NotFoundError` chứ không phải `Error`.

**`export class NotFoundError extends AppError`**

- **Để làm gì:** lỗi 404. Dùng ở `notFoundHandler` khi không route nào khớp.
- **Làm thế nào:** `constructor(message = "Not found") { super(404, message, ErrorCode.NOT_FOUND); }`.

### 1.4. `src/middleware/error-handler.ts`: `notFoundHandler`, `errorHandler`

**File này để làm gì:** mọi lỗi trong app đều chảy về đây và được trả cho client theo **1 dạng JSON duy nhất**: `{ "error": { "code": "...", "message": "...", "details": ... } }`. Web chỉ cần đọc `error.code` để biết chuyện gì xảy ra.

**`export const notFoundHandler: RequestHandler`**

- **Để làm gì:** request `GET /khong-co` đi qua hết các router mà không cái nào khớp thì rơi xuống đây. Thiếu cái này, Express trả trang HTML "Cannot GET" mặc định, không phải JSON.
- **Làm thế nào:** `(req, _res, next) => next(new NotFoundError(`Route ${req.method} ${req.path} not found`))`. Không tự trả response, để `errorHandler` lo cho đồng nhất. Tham số không dùng đặt tên bắt đầu bằng `_` để Biome khỏi cảnh báo.

**`export const errorHandler: ErrorRequestHandler`**

- **Để làm gì:** đổi mọi loại lỗi thành response JSON đúng status.
- **Làm thế nào:** import `{ AppError, ErrorCode, NotFoundError }` từ `@/errors`. Khai báo **đủ 4 tham số** `(err, _req, res, _next)`. Express nhận ra error middleware nhờ số tham số: thiếu 1 cái là handler này không bao giờ được gọi. Trong thân, kiểm tra theo thứ tự, gặp loại nào thì trả rồi `return`:

| Loại lỗi                      | Nhận biết                 | Status           | Body `error`                                                                                                                                      |
| ----------------------------- | ------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Zod (params/query sai)        | `err instanceof ZodError` | 422              | `code: ErrorCode.VALIDATION_ERROR`, `message: "Validation failed"`, `details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message }))` |
| Lỗi biết trước                | `err instanceof AppError` | `err.statusCode` | `code: err.code`, `message: err.message`, `details: err.details`                                                                                  |
| Còn lại (bug)                 | —                         | 500              | `code: ErrorCode.INTERNAL_ERROR`, `message: "Internal server error"`. Trước đó `logger.error({ err }, "Unhandled error")` để mình xem                      |

- **Vì sao lỗi 500 không trả message gốc:** message của bug có thể lộ thông tin bên trong (đường dẫn file, câu SQL...). Chỉ ghi vào log.
- Express 5 tự chuyển lỗi ném ra trong handler `async` tới `errorHandler`, nên handler không cần `try/catch`.

### 1.5. `src/modules/health/health.routes.ts`: `healthRouter`

**File này để làm gì:** API "server còn sống không". Docker healthcheck, load balancer, uptime monitor gọi route này định kỳ.

**`export const healthRouter = Router()`**

- **Làm thế nào:** `healthRouter.get("/health", (_req, res) => { res.json({ status: "ok", uptime: process.uptime() }); })`. `process.uptime()` = số giây process đã chạy (ví dụ `12.34`).

### 1.6. `src/app.ts`: `createApp()`

**File này để làm gì:** tạo Express app và gắn mọi middleware, router theo đúng thứ tự. **Chưa listen** (chưa mở cổng).

**`export const createApp = ()`** → Express app

- **Để làm gì:** `server.ts` gọi `createApp().listen(...)` để chạy thật; test gọi `request(createApp()).get("/health")` bằng `supertest`, không cần mở cổng thật. Đó là lý do tách khỏi `server.ts`.
- **Làm thế nào:** viết `export const createApp = () => { ... }`. Trong thân: `const app = express()`, rồi gắn theo thứ tự (Express chạy từ trên xuống):
  1. `app.disable("x-powered-by")`: bỏ header lộ ra là Express.
  2. `app.use(helmet())`: thêm các header bảo mật mặc định.
  3. `app.use(cors({ origin: env.CORS_ORIGIN === "*" ? true : env.CORS_ORIGIN.split(",") }))`: `"*"` thì cho mọi domain, không thì tách danh sách theo dấu phẩy.
  4. `app.use(healthRouter)` (bước 2 thêm router giá ở đây).
  5. `app.use(notFoundHandler)`: sau mọi router.
  6. `app.use(errorHandler)`: **luôn cuối cùng**.
  7. `return app`.

### 1.7. `src/server.ts`: điểm chạy chương trình

**File này để làm gì:** file `pnpm dev` chạy. Mở cổng, và khi bị tắt (Ctrl+C, Docker dừng container) thì tắt **êm**: chờ các request đang xử lý xong rồi mới thoát. Không export gì.

- **Làm thế nào:**
  1. `const server = createApp().listen(env.PORT, () => logger.info(`Server listening on :${env.PORT}`))`. Giữ biến `server` để lát nữa đóng.
  2. Viết `const shutdown = (signal: string) => { ... }`:
     - `logger.info({ signal }, "Shutting down")`.
     - `server.close(() => process.exit(0))`: ngừng nhận request mới, chờ request đang chạy xong rồi thoát với mã 0 (thành công).
     - `setTimeout(() => process.exit(1), 10_000).unref()`: đóng mãi không xong sau 10 giây thì ép thoát. `.unref()` để timer này không giữ process sống nếu mọi thứ đã đóng xong.
  3. `process.on("SIGTERM", () => shutdown("SIGTERM"))` và `process.on("SIGINT", () => shutdown("SIGINT"))`. `SIGINT` là khi bấm Ctrl+C, `SIGTERM` là khi Docker dừng container.

**Test (`tests/app.test.ts`)**, dùng `supertest`: `request(createApp()).get(...)`:

| Gọi             | Mong đợi                                 |
| --------------- | ---------------------------------------- |
| `GET /health`   | `200`, `body.status === "ok"`            |
| `GET /khong-co` | `404`, `body.error.code === ErrorCode.NOT_FOUND` |

**Kiểm tra cả bước:**

```bash
pnpm typecheck && pnpm check && pnpm test && pnpm build   # cả 4 phải xanh
pnpm dev                                                  # log: "Server listening on :3000"
curl localhost:3000/health                                # {"status":"ok","uptime":...}
```

Ctrl+C → log `Shutting down` rồi thoát.

<a id="p1-b2"></a>

## Bước 2. Core `BaseSource` + 1 nguồn

[→ Code mẫu bước 2](#p2-b2)

**Mục tiêu:** `GET /api/prices/world` trả giá vàng thế giới thật, lấy từ gold-api.com:

```json
{
  "market": "world",
  "source": "gold-api.com",
  "fetchedAt": "2026-12-07T08:00:00.000Z",
  "quotes": [{ "code": "XAU_USD", "name": "Vàng thế giới", "buy": 3591.55, "sell": null, "unit": "USD/oz" }]
}
```

`GET /api/prices/mars` (market không có) → `422 VALIDATION_ERROR`.

Quan trọng hơn route: bước này dựng **khung chung cho mọi nguồn giá** (`BaseSource`). Mỗi nguồn (gold-api, Yahoo, các tiệm vàng VN ở phase 2...) trả JSON một kiểu khác nhau. Khung lo phần giống nhau (gọi HTTP có timeout, kiểm tra format, lọc giá rác), nên thêm 1 nguồn chỉ cần viết 1 class nhỏ: gọi URL nào, đổi JSON của nó sang dạng chuẩn ra sao.

**Khái niệm dùng trong bước này:**

- **Nguồn giá (source):** 1 API bên ngoài cho biết giá vàng, ví dụ `https://api.gold-api.com/price/XAU`.
- **Market:** loại giá. Phase này chỉ có `Market.WORLD` (= `"world"`, giá thế giới, USD/oz). Phase 2 thêm `Market.VN`.
- **Quote:** 1 dòng giá đã đổi về dạng chuẩn của mình (`code`, `name`, `buy`, `sell`, `unit`), dù nguồn gốc trả JSON kiểu gì.
- **Snapshot:** kết quả 1 lần lấy giá: market nào, từ nguồn nào, lúc nào, gồm những quote nào. Đây là thứ trả cho web.
- **Abstract class:** class không `new` trực tiếp được, chỉ để class khác kế thừa. Nó viết sẵn phần chung và **bắt** lớp con viết phần riêng (method `abstract`).
- **Dependency injection (DI):** class không tự tạo thứ nó cần, ai tạo class thì truyền vào. Ở đây `PriceService` nhận danh sách nguồn từ ngoài, nên test truyền được nguồn giả.

**Luồng chạy:**

```
GET /api/prices/world
 → pricesRouter: MarketSchema.parse("world") → Market.WORLD   (sai, ví dụ "mars" → ZodError → 422)
 → PriceService.get(Market.WORLD)                         (chọn nguồn của market này)
 → GoldApiSource.fetch()            ← BaseSource viết sẵn
     → this.load()                  ← GoldApiSource tự viết
         → this.getJson(url, Body)  ← BaseSource viết sẵn
             → fetchJson(url, timeoutMs)   → gọi HTTP thật
             → Body.parse(json)            (sai format → ném lỗi)
         → đổi về Quote[]
     → lọc giá rác; không còn giá nào → ném lỗi
 → bọc thành Snapshot → res.json(...)
```

### 2.1. `src/config/env.ts`: thêm `SOURCE_TIMEOUT_MS`

**Để làm gì:** gọi API nguồn giá quá số mili giây này thì huỷ, coi như nguồn lỗi (bước 3 chuyển sang nguồn khác). Không có timeout thì 1 nguồn treo là request của user treo theo.

- **Làm thế nào:** thêm vào `schema`: `SOURCE_TIMEOUT_MS: z.coerce.number().int().positive().default(5000)`. `.env.example` thêm dòng `SOURCE_TIMEOUT_MS=5000`.

### 2.2. `src/lib/http.ts`: `fetchJson`

**File này để làm gì:** 1 hàm duy nhất để gọi HTTP lấy JSON từ các nguồn giá, có sẵn timeout, `User-Agent`, và báo lỗi khi status không phải 2xx. Mọi nguồn đi qua `BaseSource.getJson` → hàm này.

**`export const fetchJson = async (url: string, timeoutMs: number, init: RequestInit = {})`** → `Promise<unknown>`

- **Để làm gì:** ví dụ `fetchJson("https://api.gold-api.com/price/XAU", 5000)` → `{ price: 3591.55, symbol: "XAU", ... }`. Kiểu trả về cố ý là `unknown` (chưa biết dạng gì): người gọi **buộc** phải kiểm tra bằng zod mới dùng được, không lỡ tin dữ liệu bên ngoài.
- **Ném lỗi khi:** quá timeout; lỗi mạng; status không phải 2xx (message `HTTP 500 from <url>`, test kiểm tra chuỗi `HTTP 500`); body không phải JSON.
- **Làm thế nào:** viết `export const fetchJson = async (...): Promise<unknown> => { ... }`, trong thân:
  1. Gọi `fetch` có sẵn của Node (không cần axios):

     ```ts
     const res = await fetch(url, {
       ...init,
       headers: { "User-Agent": "Mozilla/5.0 gold-price-server", ...init.headers },
       signal: AbortSignal.timeout(timeoutMs),
     });
     ```

     - `init` là tuỳ chọn thêm cho `fetch` (chủ yếu là `headers`), trải vào trước.
     - `User-Agent` mặc định đặt **trước** `...init.headers`, nên người gọi ghi đè được. Yahoo trả 429 nếu thiếu header này.
     - `signal: AbortSignal.timeout(timeoutMs)`: quá giờ thì `fetch` tự huỷ và ném lỗi.
  2. `if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`)`. **Phải tự kiểm tra:** `fetch` chỉ ném lỗi khi **mạng** lỗi; status 500 vẫn tính là "thành công".
  3. `return (await res.json()) as unknown`.

### 2.3. `src/modules/prices/prices.types.ts`: các kiểu dùng chung

**File này để làm gì:** khai báo "hình dạng" dữ liệu mà mọi file trong module giá dùng chung: 3 enum, 1 schema, 3 interface. Không có logic.

- **`export enum Market { WORLD = "world" }`**: các loại giá. Code viết `Market.WORLD`, không gõ chuỗi `"world"`. Phase 2 thêm `VN = "vn"`.
- **`export const MarketSchema = z.enum(Market)`**: kiểm tra `:market` trên URL. zod 4 nhận thẳng TS enum. Router gọi `MarketSchema.parse(req.params.market)`: `"world"` → trả `Market.WORLD`; `"mars"` → `ZodError` → `422`. Thêm phần tử vào enum `Market` là schema tự nhận thêm.
- **`export enum QuoteCode { XAU_USD = "XAU_USD" }`**: mã chuẩn của mình cho từng loại vàng. Nguồn nào cũng đổi về mã này, nên web chỉ cần biết 1 bộ mã. Phase 2 thêm `SJC_BAR`, `RING_9999`.
- **`export enum Unit { USD_OZ = "USD/oz" }`**: đơn vị giá. Phase 2 thêm `VND_LUONG = "VND/luong"`.
- **`export interface Quote`**: **dạng chuẩn** của 1 dòng giá. Nguồn nào cũng phải đổi về dạng này:

| Field  | Kiểu             | Ví dụ                                  |
| ------ | ---------------- | -------------------------------------- |
| `code` | `QuoteCode`      | `QuoteCode.XAU_USD` (JSON: `"XAU_USD"`) |
| `name` | `string`         | `"Vàng thế giới"`                      |
| `buy`  | `number`         | `3591.55`                              |
| `sell` | `number \| null` | Giá thế giới chỉ có 1 giá → `null`     |
| `unit` | `Unit`           | `Unit.USD_OZ` (JSON: `"USD/oz"`)        |

- **`export interface PriceSource { readonly name: string; readonly market: Market; fetch: () => Promise<Quote[]> }`**: thứ **duy nhất** `PriceService` biết về một nguồn: tên, market, và gọi `fetch()` ra giá. Service không cần biết nguồn gọi URL nào.
- **`export interface Snapshot { market: Market; source: string; fetchedAt: Date; quotes: Quote[] }`**: kết quả 1 lần lấy giá, chính là body trả cho web (ví dụ JSON ở Mục tiêu). `source` = tên nguồn đã trả giá.

### 2.4. `src/modules/prices/sources/base-source.ts`: ★ `BaseSource`

**File này để làm gì:** khung chung cho **mọi** nguồn giá. Lớp con (ví dụ `GoldApiSource`) chỉ khai báo `name`, `market` và viết `load()` (gọi URL nào, đổi JSON sang `Quote[]` ra sao). Timeout, kiểm tra format, lọc giá rác: `BaseSource` lo hết.

```
service gọi  source.fetch()                ← BaseSource viết sẵn
               ├─ this.load()              ← lớp con viết: gọi this.getJson(url, Body), đổi sang Quote[]
               │     └─ this.getJson()     ← BaseSource viết sẵn: fetchJson + schema.parse
               ├─ lọc giá rác (isValidQuote)
               └─ không còn giá nào → throw "no valid quotes"
```

Kiểu thiết kế này gọi là _Template Method_: `fetch()` cố định các bước, chỉ chừa `load()` cho lớp con điền.

**`export abstract class BaseSource implements PriceSource`**

- `implements PriceSource`: TS bắt class phải có đủ `name`, `market`, `fetch()` như interface ở 2.3.
- **Làm thế nào:** khai báo các thành viên dưới đây trong class.

**`abstract readonly name: string`, `abstract readonly market: Market`**

- **Để làm gì:** bắt lớp con khai báo tên nguồn và market. Ví dụ `GoldApiSource` viết `readonly name = "gold-api.com"`, `readonly market = Market.WORLD`. Thiếu là TS báo lỗi.

**`constructor(protected readonly timeoutMs: number = env.SOURCE_TIMEOUT_MS)`**

- **Để làm gì:** mỗi nguồn biết timeout của mình. Chạy thật thì `new GoldApiSource()` → lấy `env.SOURCE_TIMEOUT_MS` (5000). Test truyền `new GoldApiSource(1000)` cho nhanh.
- **Làm thế nào:** viết đúng dòng trên, thân rỗng `{}`. `protected readonly` ngay trong tham số = TS tự tạo field `this.timeoutMs`; `protected` = lớp con dùng được, bên ngoài thì không.

**`protected abstract load: () => Promise<Quote[]>`**

- **Để làm gì:** chỗ **lớp con viết**: gọi API của nguồn, đổi JSON về `Quote[]`. Chưa cần lọc giá rác. `abstract` = chỉ khai báo kiểu, không có thân; lớp con không viết là TS báo lỗi.
- Khai báo dạng **thuộc tính có kiểu hàm** (`load: () => ...`), để lớp con viết bằng arrow function: `protected load = async () => { ... }`.

**`fetch = async ()` → `Promise<Quote[]>`**

- Method trong class viết dạng arrow: `fetch = async (): Promise<Quote[]> => { ... };` (có dấu `;` cuối, vì đây là 1 thuộc tính được gán hàm). Các method khác trong guide viết y như vậy.

- **Để làm gì:** hàm `PriceService` (và `fetchFirstOk` ở bước 3) gọi. Trả về **chắc chắn có ít nhất 1 giá hợp lệ**, không thì ném lỗi. Nhờ vậy nguồn trả "200 OK nhưng không có giá" (hoặc giá `0`) cũng tính là nguồn lỗi, và bước 3 chuyển sang nguồn khác.
- **Làm thế nào:**
  1. `const quotes = (await this.load()).filter(isValidQuote)`.
  2. `if (quotes.length === 0) throw new Error("no valid quotes")` (test kiểm tra đúng chuỗi này).
  3. `return quotes`.

**`protected getJson = async <S extends z.ZodType>(url: string, schema: S, init?: RequestInit)` → `Promise<z.infer<S>>`**

- **Để làm gì:** lớp con gọi trong `load()`: `const body = await this.getJson("https://api.gold-api.com/price/XAU", Body)`. `body` ra **đã có kiểu** theo schema (`body.price` là `number`), và nguồn đổi format thì ném lỗi ngay, không trả rác cho web.
- **Làm thế nào:** thân hàm chỉ 1 biểu thức nên viết gọn, không cần `{ return ... }`: `... => schema.parse(await fetchJson(url, this.timeoutMs, init));`.
  - `<S extends z.ZodType>` là _generic_ (đặt ngay trước dấu `(` của arrow function): `S` là "kiểu của schema được truyền vào". `z.infer<S>` = kiểu dữ liệu schema đó mô tả. Nhờ vậy mỗi lớp con truyền schema khác nhau mà vẫn nhận đúng kiểu.
  - Ở đầu file import `import type { z } from "zod"` (chỉ dùng làm kiểu).

**2 hàm phụ ở cuối file** (ngoài class), dùng ở bước lọc của `fetch()`:

- **`const isPositive = (n: number)` → `boolean`**: `Number.isFinite(n) && n > 0`. `isFinite` loại `NaN` và `Infinity`.
- **`const isValidQuote = (q: Quote)` → `boolean`**: `isPositive(q.buy) && (q.sell === null || isPositive(q.sell))`. Ví dụ `buy: 0` → loại; `buy: 3500, sell: null` → giữ.

**Vì sao `PriceService` chỉ biết interface `PriceSource`, không biết `BaseSource`:** `BaseSource` chỉ là khung tiện lợi cài sẵn interface đó, không bắt buộc kế thừa. Test dùng object giả `{ name, market, fetch }` (không kế thừa gì) vẫn đưa vào service được.

### 2.5. `src/modules/prices/sources/gold-api.source.ts`: `GoldApiSource`

**File này để làm gì:** nguồn giá thế giới đầu tiên. Gọi `GET https://api.gold-api.com/price/XAU`, API trả `{ "price": 3591.55, "symbol": "XAU", ... }`, đổi thành 1 `Quote` `XAU_USD`.

- **`Body = z.object({ price: z.number() })`** (đầu file): schema của JSON nguồn trả về. Chỉ khai báo field mình dùng (`price`); field khác zod bỏ qua. Thiếu `price` hoặc `price` không phải số → `getJson` ném lỗi.

**`export class GoldApiSource extends BaseSource`**

- Import `{ Market, type Quote, QuoteCode, Unit }` từ `../prices.types` (`type Quote` vì chỉ dùng làm kiểu).
- `readonly name = "gold-api.com"`, `readonly market = Market.WORLD`.
- **`protected load = async ()` → `Promise<Quote[]>`:**
  1. `const body = await this.getJson("https://api.gold-api.com/price/XAU", Body)`.
  2. `return [{ code: QuoteCode.XAU_USD, name: "Vàng thế giới", buy: body.price, sell: null, unit: Unit.USD_OZ }]`.

### 2.6. `src/modules/prices/sources/index.ts`: `allSources()`

**File này để làm gì:** danh sách **mọi** nguồn giá của app, ở 1 chỗ. Thêm nguồn mới = thêm 1 dòng ở đây.

**`export const allSources = ()`** → `PriceSource[]`

- **Để làm gì:** `app.ts` gọi `new PriceService(allSources())` để service có nguồn thật. Trong cùng một market, **đứng trước = được thử trước** (bước 3 dùng thứ tự này).
- **Làm thế nào:** `export const allSources = (): PriceSource[] => [new GoldApiSource()];`. Mỗi lần gọi tạo instance mới.

### 2.7. `src/modules/prices/prices.service.ts`: `PriceService`

**File này để làm gì:** logic "lấy giá của 1 market": chọn nguồn, gọi nguồn, bọc kết quả thành `Snapshot`. Router chỉ gọi `service.get(market)`.

**`export class PriceService`**

**`constructor(private readonly sources: PriceSource[])`**

- **Để làm gì:** nhận danh sách nguồn từ ngoài (dependency injection). Chạy thật: `new PriceService(allSources())`. Test: `new PriceService([fakeSource("a", [xau(3500)])])`, không gọi mạng.
- **Làm thế nào:** viết đúng dòng trên, thân rỗng `{}`. `private readonly sources` = TS tự tạo field `this.sources`.

**`get = async (market: Market)` → `Promise<Snapshot>`** (tạm thời, bước 3 sửa)

- **Để làm gì:** `GET /api/prices/world` gọi `service.get(Market.WORLD)` để có body trả về.
- **Làm thế nào:**
  1. `const source = this.sources.find((s) => s.market === market)`: lấy nguồn **đầu tiên** của market đó.
  2. `if (!source) throw new Error(`No source for ${market}`)`: `Error` thường → `500` (cấu hình thiếu nguồn là bug).
  3. `const quotes = await source.fetch()`.
  4. `return { market, source: source.name, fetchedAt: new Date(), quotes }`.

### 2.8. `src/modules/prices/prices.routes.ts`: `pricesRouter(service)`

**File này để làm gì:** khai báo route `GET /prices/:market`. Nhận HTTP request, kiểm tra `:market`, gọi service, trả JSON.

**`export const pricesRouter = (service: PriceService)`** → `Router`

- **Để làm gì:** là **hàm nhận `service`** chứ không phải biến `Router` dùng chung, để `app.ts` truyền service thật còn test truyền service dùng nguồn giả.
- **Làm thế nào:**
  1. `const router = Router()`.
  2. `router.get("/prices/:market", async (req, res) => { ... })`, trong handler:
     - `const market = MarketSchema.parse(req.params.market)`. `req.params.market` là phần `:market` trên URL (`/prices/world` → `"world"` → parse ra `Market.WORLD`). Giá trị lạ (`"mars"`) → `ZodError` → `errorHandler` tự trả `422`.
     - `res.json(await service.get(market))`. Service ném lỗi thì Express 5 tự chuyển tới `errorHandler`.
  3. `return router`.

### 2.9. `src/app.ts`: `createApp(deps?)`

**Sửa để làm gì:** gắn route giá vào app, và cho test truyền `PriceService` giả vào.

**`export interface AppDeps { priceService: PriceService }`**

- **Để làm gì:** liệt kê những thứ `createApp` cần mà test muốn thay. Bước này chỉ có `priceService`.

**`createApp(deps: AppDeps = { priceService: new PriceService(allSources()) })`** (đổi chữ ký: từ bước này `createApp` nhận thêm `deps`)

- **Để làm gì:**
  - Chạy thật: `server.ts` vẫn gọi `createApp()` không truyền gì → dùng **giá trị mặc định** của tham số = service với nguồn thật. `server.ts` không phải sửa.
  - Test: `createApp({ priceService: new PriceService([fakeSource(...)]) })` → không gọi mạng.
- **Làm thế nào:**
  1. Đổi dòng khai báo hàm thành `export const createApp = (deps: AppDeps = { priceService: new PriceService(allSources()) }) => { ... }`.
  2. Sau `app.use(healthRouter)`, thêm `app.use("/api", pricesRouter(deps.priceService))`. Prefix `/api` + route `/prices/:market` = `/api/prices/:market`.
  3. Giữ `notFoundHandler`, `errorHandler` ở cuối.

**Cạm bẫy:**

- Test gọi API thật → chậm, lúc pass lúc fail (mạng, nguồn sập). Giả `fetch` toàn cục bằng `vi.spyOn(globalThis, "fetch")`, cho nó trả `new Response(JSON.stringify(body), { status })`.
- Quên `vi.restoreAllMocks()` trong `afterEach` → `fetch` giả của test này lọt sang test khác.
- Quên kiểm tra `res.ok` trong `fetchJson` → nguồn trả `500` mà vẫn đi tiếp, lỗi khó hiểu ở bước parse.

**Test:**

`tests/helpers.ts`: 3 hàm dùng lại cho các bước sau:

- **`export const xau = (price: number)`** → `Quote`: tạo nhanh 1 quote `{ code: QuoteCode.XAU_USD, name: "Vàng thế giới", buy: price, sell: null, unit: Unit.USD_OZ }`.
- **`export const fakeSource = (name, result: Quote[] | Error, market: Market = Market.WORLD)`** → `PriceSource`: nguồn giả. Trả object `({ name, market, fetch: vi.fn(async () => { ... }) })` (bọc trong `()` để arrow function trả object): `result` là `Error` thì ném, không thì trả `result`. `vi.fn` để test đếm được `fetch` đã bị gọi chưa.
- **`export const mockFetchJson = (body: unknown, status = 200)`**: giả `fetch` toàn cục: `vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(body), { status }))`.

| File                    | Ca                                                                                         | Mong đợi                                     |
| ----------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------- |
| `base-source.test.ts`   | Lớp con `TestSource` (`name = "test"`, `market = Market.WORLD`, constructor nhận `Quote[]` rồi `super(1000)`, `protected load = async () => this.data`) với `[xau(0), xau(NaN), xau(3500)]` | `fetch()` chỉ còn `[xau(3500)]`              |
|                         | `TestSource([xau(-1)])`                                                                    | Ném `"no valid quotes"`                      |
| `sources.test.ts`       | (`afterEach(() => vi.restoreAllMocks())`) `mockFetchJson({ price: 3591.55, symbol: "XAU" })` → `new GoldApiSource(1000).fetch()` | Đúng nguyên object `Quote` `QuoteCode.XAU_USD` |
|                         | `mockFetchJson({}, 500)`                                                                   | Ném lỗi chứa `"HTTP 500"`                    |
|                         | `mockFetchJson({ hello: "world" })` (thiếu `price`)                                        | Ném lỗi                                      |
| `prices.test.ts`        | Hàm phụ `appWith(...sources)`: mỗi phần tử là bộ tham số của `fakeSource`, trả `createApp({ priceService: new PriceService(...) })`. `GET /api/prices/world` với `appWith(["a", [xau(3500)]])` | `200`, body khớp `{ market: Market.WORLD, source: "a", quotes: [{ buy: 3500 }] }` |
|                         | `GET /api/prices/mars`                                                                     | `422`                                        |

**Thử bằng tay:** `pnpm dev` rồi `curl localhost:3000/api/prices/world` → JSON giá thật như ở Mục tiêu.

<a id="p1-b3"></a>

## Bước 3. Xoay nguồn (fallback)

[→ Code mẫu bước 3](#p2-b3)

**Mục tiêu:** market `world` có 3 nguồn: gold-api.com → Yahoo → vang.today. Nguồn 1 sập (lỗi mạng, timeout, đổi format, trả giá 0) → tự dùng nguồn 2 → nguồn 3. Web vẫn nhận giá, chỉ khác `"source"`. Sập hết → `503`:

```json
{
  "error": {
    "code": "SOURCES_UNAVAILABLE",
    "message": "All price sources failed",
    "details": [
      "gold-api.com: HTTP 500 from https://api.gold-api.com/price/XAU",
      "yahoo: The operation was aborted due to timeout",
      "vang.today: no valid quotes"
    ]
  }
}
```

**Fallback** = có phương án dự phòng: cái chính hỏng thì dùng cái phụ. API miễn phí hay sập hoặc giới hạn lượt gọi, nên cần nhiều nguồn.

**Luồng chạy:**

```
PriceService.get(Market.WORLD)
 → lọc nguồn có market Market.WORLD: [GoldApi, Yahoo, VangTodayWorld]
 → fetchFirstOk([...])
     GoldApi.fetch()  ✗ → ghi lại "gold-api.com: HTTP 500 from <url>", thử tiếp
     Yahoo.fetch()    ✓ → trả { source: "yahoo", quotes }    (VangToday không bị gọi)
     (cả 3 đều ✗)     → ném AllSourcesFailedError([3 lý do]) → errorHandler → 503
```

### 3.1. `src/errors.ts`: thêm `AllSourcesFailedError`

**Để làm gì:** lỗi khi mọi nguồn của market đều sập. Client nhận `503 SOURCES_UNAVAILABLE`, `details` ghi lý do từng nguồn để mình đọc là biết nguồn nào hỏng vì sao.

**`export class AllSourcesFailedError extends AppError`**

- **Làm thế nào:**
  1. Thêm `SOURCES_UNAVAILABLE = "SOURCES_UNAVAILABLE"` vào `enum ErrorCode`.
  2. `constructor(details: string[]) { super(503, "All price sources failed", ErrorCode.SOURCES_UNAVAILABLE, details); }`.
- `errorHandler` đã xử lý mọi `AppError` (trả `statusCode`, `code`, `details`), nên **không cần sửa** handler.

### 3.2. `src/modules/prices/sources/vang-today.source.ts`: `VangTodayWorldSource`

**File này để làm gì:** nguồn world thứ 3. API `GET https://www.vang.today/api/prices` trả giá của **nhiều loại vàng** trong 1 object, mỗi loại 1 key:

```json
{ "success": true, "prices": { "XAUUSD": { "buy": 3590.25, "sell": 0 }, "SJL1L10": { "buy": 130000000, "sell": 135000000 }, "...": {} } }
```

Nguồn này chỉ lấy key `XAUUSD`. Bước 4 (phase 2) dùng lại cùng API cho market `vn`.

**3 hằng ở đầu file** (bước 4 dùng lại):

- `const URL = "https://www.vang.today/api/prices"`.
- `const Item = z.object({ buy: z.number(), sell: z.number() })`: giá của 1 loại vàng.
- `const Body = z.object({ success: z.literal(true), prices: z.record(z.string(), Item) })`:
  - `z.literal(true)`: `success` phải **đúng bằng** `true`; API trả `success: false` → ném lỗi → chuyển nguồn.
  - `z.record(z.string(), Item)`: object có key **không biết trước** (`XAUUSD`, `SJL1L10`...), mỗi value có dạng `Item`.

**`export class VangTodayWorldSource extends BaseSource`**

- `readonly name = "vang.today"`, `readonly market = Market.WORLD`.
- **`protected load = async ()` → `Promise<Quote[]>`:**
  1. `const { prices } = await this.getJson(URL, Body)`.
  2. `const xau = prices.XAUUSD`. Không có → `return []`; `BaseSource.fetch()` sẽ biến thành lỗi `"no valid quotes"`.
  3. Có → `return [{ code: QuoteCode.XAU_USD, name: "Vàng thế giới", buy: xau.buy, sell: null, unit: Unit.USD_OZ }]`. `sell: null` vì API trả `sell: 0` (không có giá bán).

### 3.3. `src/modules/prices/sources/yahoo.source.ts`: `YahooSource`

**File này để làm gì:** nguồn world thứ 2. Lấy giá vàng tương lai COMEX (mã `GC=F`) trên Yahoo Finance, sát với giá thế giới. API `GET https://query1.finance.yahoo.com/v8/finance/chart/GC=F` trả JSON lồng nhiều tầng:

```json
{ "chart": { "result": [ { "meta": { "regularMarketPrice": 3590.6 } } ] } }
```

- **`Body`** (đầu file): `z.object({ chart: z.object({ result: z.array(z.object({ meta: z.object({ regularMarketPrice: z.number() }) })).min(1) }) })`. Viết lồng đúng như JSON; `.min(1)` = mảng `result` phải có ít nhất 1 phần tử.

**`export class YahooSource extends BaseSource`**

- `readonly name = "yahoo"`, `readonly market = Market.WORLD`.
- **`protected load = async ()` → `Promise<Quote[]>`:**
  1. `const body = await this.getJson("https://query1.finance.yahoo.com/v8/finance/chart/GC=F", Body)`.
  2. `const price = body.chart.result[0]?.meta.regularMarketPrice ?? 0`. Project bật `noUncheckedIndexedAccess`, nên TS coi `result[0]` **có thể `undefined`** dù schema đã `.min(1)` → phải dùng `?.` và `?? 0`. Giá `0` sẽ bị `BaseSource` lọc thành lỗi.
  3. `return [{ code: QuoteCode.XAU_USD, name: "Vàng thế giới", buy: price, sell: null, unit: Unit.USD_OZ }]`.

### 3.4. `src/modules/prices/sources/index.ts`: thêm 2 nguồn

**Để làm gì:** đăng ký 2 nguồn mới, theo đúng thứ tự ưu tiên.

- **Làm thế nào:** import 2 class mới, rồi sửa `allSources`:

  ```ts
  export const allSources = (): PriceSource[] => [
    // world
    new GoldApiSource(),
    new YahooSource(),
    new VangTodayWorldSource(),
  ];
  ```

  Thứ tự trong mảng = thứ tự được thử: GoldApi → Yahoo → VangTodayWorld.

### 3.5. `src/modules/prices/fallback.ts`: `fetchFirstOk(sources)`

**File này để làm gì:** chứa logic xoay nguồn: thử lần lượt từng nguồn, nguồn nào trả giá trước thì dùng nguồn đó.

**`export const fetchFirstOk = async (sources: PriceSource[])`** → `Promise<{ source: string; quotes: Quote[] }>`

- **Để làm gì:** `PriceService.get` đưa vào danh sách nguồn **đã lọc đúng market**, xếp theo ưu tiên, và nhận lại tên + giá của **nguồn đầu tiên thành công**. Ví dụ `[GoldApi (sập), Yahoo (OK), VangToday]` → `{ source: "yahoo", quotes: [...] }`, VangToday không bị gọi. Không nguồn nào thành công (kể cả khi `sources` rỗng) → ném `AllSourcesFailedError`.
- **Làm thế nào:**
  1. `const errors: string[] = []`: gom lý do lỗi của từng nguồn.
  2. `for (const source of sources) { try { ... } catch (err) { ... } }`:
     - Trong `try`:
       - `const quotes = await source.fetch()`.
       - `if (quotes.length === 0) throw new Error("empty result")`: ném ngay trong `try` để rơi xuống cùng nhánh `catch`. Phòng nguồn không kế thừa `BaseSource` (như nguồn giả trong test) trả mảng rỗng. Vì vậy `details` có thể có dòng kiểu `"pnj: empty result"`.
       - `return { source: source.name, quotes }`: thành công là trả ngay, **không gọi các nguồn sau**.
     - Trong `catch`:
       - `const msg = `${source.name}: ${err instanceof Error ? err.message : String(err)}``. Lỗi không phải `Error` (ai đó `throw "abc"`) thì dùng `String(err)`.
       - `logger.warn(msg)`, `errors.push(msg)`, rồi vòng lặp sang nguồn kế.
  3. Hết vòng lặp (không nguồn nào `return`) → `throw new AllSourcesFailedError(errors)`.
- **Vì sao thử lần lượt, không gọi song song (`Promise.any`):** song song nhanh hơn khi nguồn 1 chậm, nhưng **mỗi lần gọi đốt lượt của mọi nguồn** (API miễn phí giới hạn số lượt). Từ [bước 6](02-GIA-VN-CACHE-TU-DONG.md#p1-b6) giá được cache, chỉ gọi nguồn ~1 lần/giờ, nên tuần tự là đủ.

### 3.6. `src/modules/prices/prices.service.ts`: sửa `get()`

**Sửa để làm gì:** thay vì chỉ dùng 1 nguồn đầu tiên, đưa **mọi** nguồn của market vào `fetchFirstOk` để có xoay nguồn.

**`get = async (market: Market)` → `Promise<Snapshot>`**

- **Làm thế nào:**
  1. `const candidates = this.sources.filter((s) => s.market === market)`: `filter` thay cho `find`, lấy tất cả theo đúng thứ tự.
  2. `const { source, quotes } = await fetchFirstOk(candidates)`. Bỏ dòng `throw new Error("No source...")` cũ: danh sách rỗng thì `fetchFirstOk` đã ném `AllSourcesFailedError`.
  3. `return { market, source, fetchedAt: new Date(), quotes }`.

**Cạm bẫy:**

- Yahoo trả `429` nếu thiếu header `User-Agent`. Header này đã đặt trong `fetchJson` ở bước 2.
- Nguồn trả `200` nhưng không có giá → `BaseSource.fetch()` đã biến thành lỗi `"no valid quotes"` → fallback vẫn chuyển nguồn. Đừng bỏ bước lọc trong `fetch()`.
- `fetchFirstOk` ném lỗi thường thay vì `AllSourcesFailedError` → client nhận `500 INTERNAL_ERROR` thay vì `503 SOURCES_UNAVAILABLE`, mất `details`.

**Test:**

| File                | Ca                                                                                   | Mong đợi                                                                                |
| ------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `fallback.test.ts`  | `fetchFirstOk([fakeSource("a", [xau(1)]), b])`                                       | `{ source: "a" }`, và `b.fetch` **không** được gọi (`not.toHaveBeenCalled()`)           |
|                     | Nguồn `a` ném `Error("down")`, nguồn `b` trả `[xau(2)]`                              | `{ source: "b", quotes: [{ buy: 2 }] }`                                                 |
|                     | Nguồn `a` trả `[]`, nguồn `b` OK                                                     | `source === "b"`                                                                        |
|                     | `a` ném `Error("x")`, `b` ném `Error("y")`                                           | Ném `AllSourcesFailedError`, khớp `{ statusCode: 503, details: ["a: x", "b: y"] }`      |
| `prices.test.ts`    | (nhóm "xoay nguồn qua API", dùng `appWith`) `a` ném lỗi, `b` OK                      | `body.source === "b"`                                                                   |
|                     | Chỉ 1 nguồn và nó sập                                                                | `503`, `body.error.code === ErrorCode.SOURCES_UNAVAILABLE`                              |
| `sources.test.ts`   | yahoo: `mockFetchJson({ chart: { result: [{ meta: { regularMarketPrice: 3590.6 } }] } })` | `[{ code: QuoteCode.XAU_USD, buy: 3590.6 }]`                                         |
|                     | vang.today (world): `prices` có `XAUUSD: { buy: 3590.25, sell: 0 }`                  | `[{ buy: 3590.25 }]`                                                                    |
|                     | vang.today (world): `prices: {}`                                                     | Ném `"no valid quotes"`                                                                 |

---

<a id="loi-hay-gap"></a>

# LỖI HAY GẶP (PHASE 1)

| Triệu chứng                                   | Nguyên nhân                                                                       | Sửa                                                                  |
| --------------------------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `tsx: not found` / `vitest: not found`        | Chưa cài thư viện                                                                 | Chạy lại đúng lệnh cài ở [0.3](#buoc-0)                              |
| `ERR_PNPM_IGNORED_BUILDS ... esbuild`         | Thiếu `pnpm-workspace.yaml` (`allowBuilds`), pnpm không cho `esbuild` chạy script cài | Tạo file theo 0.2 rồi `pnpm install`                             |
| `Invalid environment variables:` rồi thoát    | `.env` có giá trị sai kiểu, ví dụ `PORT=abc`, `LOG_LEVEL=verbose`                 | Sửa `.env` theo bảng biến ở bước 1                                   |
| Route lạ trả HTML "Cannot GET" thay vì JSON   | Quên `app.use(notFoundHandler)`                                                   | Gắn `notFoundHandler` sau mọi router, `errorHandler` cuối cùng (1.6) |
| Mọi route (kể cả `/health`) đều `404`         | `notFoundHandler` đặt **trước** các router                                        | Đưa nó xuống sau mọi router (1.6)                                    |
| Lỗi trả HTML / không vào `errorHandler`       | `errorHandler` khai báo thiếu tham số (không đủ 4)                                | Viết đủ `(err, _req, res, _next)` (1.4)                              |
| Yahoo trả `429`                               | Thiếu header `User-Agent`                                                         | Đặt header trong `fetchJson` (2.2)                                   |
| Test lúc pass lúc fail, chạy chậm             | Test gọi API thật                                                                 | Dùng `mockFetchJson` / `fakeSource`, `afterEach(vi.restoreAllMocks)` |

---

# PHẦN 2. CODE ĐÁP ÁN

Mỗi bước chỉ liệt kê file **mới hoặc có sửa**, nội dung là **cả file** tại thời điểm cuối bước đó. Test được thu gọn, bấm để mở.

<a id="p2-b1"></a>

## Bước 1. Khung server

Thứ tự viết: `.env.example` → `src/config/env.ts` → `src/config/logger.ts` → `src/errors.ts` → `src/middleware/error-handler.ts` → `src/modules/health/health.routes.ts` → `src/app.ts` → `src/server.ts`

**`.env.example`**

```bash
NODE_ENV=development
PORT=3000
LOG_LEVEL=debug
CORS_ORIGIN=*
```

**`src/config/env.ts`**

```ts
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  CORS_ORIGIN: z.string().default("*"),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment variables:", z.prettifyError(parsed.error));
  process.exit(1);
}

export const env = parsed.data;
```

**`src/config/logger.ts`**

```ts
import pino from "pino";
import { env } from "./env";

export const logger = pino({
  level: env.LOG_LEVEL,
  ...(env.NODE_ENV === "development"
    ? { transport: { target: "pino-pretty", options: { colorize: true } } }
    : {}),
});
```

**`src/errors.ts`**

```ts
/** Mọi mã lỗi trả cho client. Client `switch` theo mã này. */
export enum ErrorCode {
  APP_ERROR = "APP_ERROR",
  NOT_FOUND = "NOT_FOUND",
  VALIDATION_ERROR = "VALIDATION_ERROR",
  INTERNAL_ERROR = "INTERNAL_ERROR",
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
  constructor(message = "Not found") {
    super(404, message, ErrorCode.NOT_FOUND);
  }
}
```

**`src/middleware/error-handler.ts`**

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
        details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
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
  logger.error({ err }, "Unhandled error");
  res
    .status(500)
    .json({ error: { code: ErrorCode.INTERNAL_ERROR, message: "Internal server error" } });
};
```

**`src/modules/health/health.routes.ts`**

```ts
import { Router } from "express";

export const healthRouter = Router();

healthRouter.get("/health", (_req, res) => {
  res.json({ status: "ok", uptime: process.uptime() });
});
```

**`src/app.ts`**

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
  app.use(cors({ origin: env.CORS_ORIGIN === "*" ? true : env.CORS_ORIGIN.split(",") }));

  app.use(healthRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
};
```

**`src/server.ts`**

```ts
import { createApp } from "./app";
import { env } from "./config/env";
import { logger } from "./config/logger";

const server = createApp().listen(env.PORT, () => {
  logger.info(`Server listening on :${env.PORT}`);
});

const shutdown = (signal: string) => {
  logger.info({ signal }, "Shutting down");
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
```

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
});
```

</details>

<a id="p2-b2"></a>

## Bước 2. Core `BaseSource` + 1 nguồn

Thứ tự viết: `.env.example` → `src/config/env.ts` → `src/lib/http.ts` → `src/modules/prices/prices.types.ts` → `src/modules/prices/sources/base-source.ts` → `src/modules/prices/sources/gold-api.source.ts` → `src/modules/prices/sources/index.ts` → `src/modules/prices/prices.service.ts` → `src/modules/prices/prices.routes.ts` → `src/app.ts`

**`.env.example`**

```bash
NODE_ENV=development
PORT=3000
LOG_LEVEL=debug
CORS_ORIGIN=*
SOURCE_TIMEOUT_MS=5000
```

**`src/config/env.ts`**

```ts
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  CORS_ORIGIN: z.string().default("*"),
  SOURCE_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment variables:", z.prettifyError(parsed.error));
  process.exit(1);
}

export const env = parsed.data;
```

**`src/lib/http.ts`**

```ts
/** Gọi GET lấy JSON. Quá `timeoutMs` thì huỷ; status không phải 2xx thì ném lỗi. */
export const fetchJson = async (
  url: string,
  timeoutMs: number,
  init: RequestInit = {},
): Promise<unknown> => {
  const res = await fetch(url, {
    ...init,
    headers: { "User-Agent": "Mozilla/5.0 gold-price-server", ...init.headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return (await res.json()) as unknown;
};
```

**`src/modules/prices/prices.types.ts`**

```ts
import { z } from "zod";

export enum Market {
  WORLD = "world",
}
/** Kiểm tra `:market` trên URL: chỉ nhận giá trị có trong enum `Market`. */
export const MarketSchema = z.enum(Market);

/** Mã chuẩn của mình cho từng loại vàng (nguồn nào cũng đổi về mã này). */
export enum QuoteCode {
  XAU_USD = "XAU_USD",
}

export enum Unit {
  USD_OZ = "USD/oz",
}

/** Một dòng giá đã chuẩn hoá, nguồn nào cũng phải trả về dạng này. */
export interface Quote {
  code: QuoteCode;
  name: string;
  buy: number;
  sell: number | null; // giá thế giới chỉ có 1 giá -> null
  unit: Unit;
}

/** Thứ duy nhất service cần biết về một nguồn. */
export interface PriceSource {
  readonly name: string;
  readonly market: Market;
  fetch: () => Promise<Quote[]>;
}

export interface Snapshot {
  market: Market;
  source: string;
  fetchedAt: Date;
  quotes: Quote[];
}
```

**`src/modules/prices/sources/base-source.ts`**

```ts
import type { z } from "zod";
import { env } from "@/config/env";
import { fetchJson } from "@/lib/http";
import type { Market, PriceSource, Quote } from "../prices.types";

/**
 * Khung chung cho mọi nguồn giá.
 * Thêm nguồn mới: kế thừa class này, khai báo `name`, `market`, viết `load = async () => ...`.
 * Timeout, kiểm tra format, lọc giá rác: base lo hết.
 */
export abstract class BaseSource implements PriceSource {
  abstract readonly name: string;
  abstract readonly market: Market;

  constructor(protected readonly timeoutMs: number = env.SOURCE_TIMEOUT_MS) {}

  /** Lớp con viết: gọi API rồi chuyển về Quote[]. */
  protected abstract load: () => Promise<Quote[]>;

  /** Service gọi hàm này. Không còn giá hợp lệ nào thì ném lỗi để chuyển nguồn khác. */
  fetch = async (): Promise<Quote[]> => {
    const quotes = (await this.load()).filter(isValidQuote);
    if (quotes.length === 0) throw new Error("no valid quotes");
    return quotes;
  };

  /** GET JSON rồi kiểm tra bằng schema Zod; sai format thì ném lỗi. */
  protected getJson = async <S extends z.ZodType>(
    url: string,
    schema: S,
    init?: RequestInit,
  ): Promise<z.infer<S>> => schema.parse(await fetchJson(url, this.timeoutMs, init));
}

const isPositive = (n: number) => Number.isFinite(n) && n > 0;
const isValidQuote = (q: Quote) => isPositive(q.buy) && (q.sell === null || isPositive(q.sell));
```

**`src/modules/prices/sources/gold-api.source.ts`**

```ts
import { z } from "zod";
import { Market, type Quote, QuoteCode, Unit } from "../prices.types";
import { BaseSource } from "./base-source";

const Body = z.object({ price: z.number() });

export class GoldApiSource extends BaseSource {
  readonly name = "gold-api.com";
  readonly market = Market.WORLD;

  protected load = async (): Promise<Quote[]> => {
    const body = await this.getJson("https://api.gold-api.com/price/XAU", Body);
    return [
      {
        code: QuoteCode.XAU_USD,
        name: "Vàng thế giới",
        buy: body.price,
        sell: null,
        unit: Unit.USD_OZ,
      },
    ];
  };
}
```

**`src/modules/prices/sources/index.ts`**

```ts
import type { PriceSource } from "../prices.types";
import { GoldApiSource } from "./gold-api.source";

/**
 * Tất cả nguồn giá. Thêm nguồn mới = thêm 1 dòng.
 * Trong cùng một market, đứng trước = ưu tiên thử trước.
 */
export const allSources = (): PriceSource[] => [new GoldApiSource()];
```

**`src/modules/prices/prices.service.ts`**

```ts
import type { Market, PriceSource, Snapshot } from "./prices.types";

export class PriceService {
  constructor(private readonly sources: PriceSource[]) {}

  get = async (market: Market): Promise<Snapshot> => {
    const source = this.sources.find((s) => s.market === market);
    if (!source) throw new Error(`No source for ${market}`);
    const quotes = await source.fetch();
    return { market, source: source.name, fetchedAt: new Date(), quotes };
  };
}
```

**`src/modules/prices/prices.routes.ts`**

```ts
import { Router } from "express";
import type { PriceService } from "./prices.service";
import { MarketSchema } from "./prices.types";

export const pricesRouter = (service: PriceService) => {
  const router = Router();

  router.get("/prices/:market", async (req, res) => {
    const market = MarketSchema.parse(req.params.market);
    res.json(await service.get(market));
  });

  return router;
};
```

**`src/app.ts`**

```ts
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env";
import { errorHandler, notFoundHandler } from "./middleware/error-handler";
import { healthRouter } from "./modules/health/health.routes";
import { pricesRouter } from "./modules/prices/prices.routes";
import { PriceService } from "./modules/prices/prices.service";
import { allSources } from "./modules/prices/sources";

export interface AppDeps {
  priceService: PriceService;
}

export const createApp = (deps: AppDeps = { priceService: new PriceService(allSources()) }) => {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN === "*" ? true : env.CORS_ORIGIN.split(",") }));

  app.use(healthRouter);
  app.use("/api", pricesRouter(deps.priceService));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
};
```

<details><summary><code>tests/helpers.ts</code></summary>

```ts
import { vi } from "vitest";
import {
  Market,
  type PriceSource,
  type Quote,
  QuoteCode,
  Unit,
} from "@/modules/prices/prices.types";

export const xau = (price: number): Quote => ({
  code: QuoteCode.XAU_USD,
  name: "Vàng thế giới",
  buy: price,
  sell: null,
  unit: Unit.USD_OZ,
});

/** Nguồn giả: trả `result`, hoặc ném lỗi nếu truyền Error. Đếm số lần gọi qua `fetch`. */
export const fakeSource = (
  name: string,
  result: Quote[] | Error,
  market: Market = Market.WORLD,
): PriceSource => ({
  name,
  market,
  fetch: vi.fn(async () => {
    if (result instanceof Error) throw result;
    return result;
  }),
});

/** Giả `fetch` toàn cục trả về `body` (JSON) với status cho trước. */
export const mockFetchJson = (body: unknown, status = 200) =>
  vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(JSON.stringify(body), { status }));
```

</details>

<details><summary><code>tests/base-source.test.ts</code></summary>

```ts
import { describe, expect, it } from "vitest";
import { Market, type Quote } from "@/modules/prices/prices.types";
import { BaseSource } from "@/modules/prices/sources/base-source";
import { xau } from "./helpers";

/** Nguồn thử nghiệm: load() trả gì thì dùng nấy. */
class TestSource extends BaseSource {
  readonly name = "test";
  readonly market = Market.WORLD;
  constructor(private readonly data: Quote[]) {
    super(1000);
  }
  protected load = async () => this.data;
}

describe("BaseSource", () => {
  it("lọc bỏ giá <= 0 hoặc NaN, giữ giá hợp lệ", async () => {
    const quotes = await new TestSource([xau(0), xau(Number.NaN), xau(3500)]).fetch();
    expect(quotes).toEqual([xau(3500)]);
  });

  it("không còn giá hợp lệ nào -> ném lỗi", async () => {
    await expect(new TestSource([xau(-1)]).fetch()).rejects.toThrow("no valid quotes");
  });
});
```

</details>

<details><summary><code>tests/prices.test.ts</code></summary>

```ts
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "@/app";
import { PriceService } from "@/modules/prices/prices.service";
import { Market } from "@/modules/prices/prices.types";
import { fakeSource, xau } from "./helpers";

const appWith = (...sources: Parameters<typeof fakeSource>[]) =>
  createApp({ priceService: new PriceService(sources.map((s) => fakeSource(...s))) });

describe("GET /api/prices/:market", () => {
  it("trả giá từ nguồn", async () => {
    const res = await request(appWith(["a", [xau(3500)]])).get("/api/prices/world");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ market: Market.WORLD, source: "a", quotes: [{ buy: 3500 }] });
  });

  it("market lạ -> 422", async () => {
    const res = await request(appWith()).get("/api/prices/mars");
    expect(res.status).toBe(422);
  });
});
```

</details>

<details><summary><code>tests/sources.test.ts</code></summary>

```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { GoldApiSource } from "@/modules/prices/sources/gold-api.source";
import { QuoteCode, Unit } from "@/modules/prices/prices.types";
import { mockFetchJson } from "./helpers";

afterEach(() => vi.restoreAllMocks());

describe("gold-api.com", () => {
  it("chuẩn hoá về XAU_USD", async () => {
    mockFetchJson({ price: 3591.55, symbol: "XAU" });
    expect(await new GoldApiSource(1000).fetch()).toEqual([
      {
        code: QuoteCode.XAU_USD,
        name: "Vàng thế giới",
        buy: 3591.55,
        sell: null,
        unit: Unit.USD_OZ,
      },
    ]);
  });

  it("HTTP 500 -> ném lỗi", async () => {
    mockFetchJson({}, 500);
    await expect(new GoldApiSource(1000).fetch()).rejects.toThrow("HTTP 500");
  });

  it("data rác (thiếu price) -> ném lỗi", async () => {
    mockFetchJson({ hello: "world" });
    await expect(new GoldApiSource(1000).fetch()).rejects.toThrow();
  });
});
```

</details>

<a id="p2-b3"></a>

## Bước 3. Xoay nguồn (fallback)

Thứ tự viết: `src/errors.ts` → `src/modules/prices/sources/vang-today.source.ts` → `src/modules/prices/sources/yahoo.source.ts` → `src/modules/prices/sources/index.ts` → `src/modules/prices/fallback.ts` → `src/modules/prices/prices.service.ts`

**`src/errors.ts`**

```ts
/** Mọi mã lỗi trả cho client. Client `switch` theo mã này. */
export enum ErrorCode {
  APP_ERROR = "APP_ERROR",
  NOT_FOUND = "NOT_FOUND",
  VALIDATION_ERROR = "VALIDATION_ERROR",
  INTERNAL_ERROR = "INTERNAL_ERROR",
  SOURCES_UNAVAILABLE = "SOURCES_UNAVAILABLE",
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
  constructor(message = "Not found") {
    super(404, message, ErrorCode.NOT_FOUND);
  }
}

export class AllSourcesFailedError extends AppError {
  constructor(details: string[]) {
    super(503, "All price sources failed", ErrorCode.SOURCES_UNAVAILABLE, details);
  }
}
```

**`src/modules/prices/sources/vang-today.source.ts`**

```ts
import { z } from "zod";
import { Market, type Quote, QuoteCode, Unit } from "../prices.types";
import { BaseSource } from "./base-source";

const URL = "https://www.vang.today/api/prices";
const Item = z.object({ buy: z.number(), sell: z.number() });
const Body = z.object({ success: z.literal(true), prices: z.record(z.string(), Item) });

export class VangTodayWorldSource extends BaseSource {
  readonly name = "vang.today";
  readonly market = Market.WORLD;

  protected load = async (): Promise<Quote[]> => {
    const { prices } = await this.getJson(URL, Body);
    const xau = prices.XAUUSD;
    if (!xau) return [];
    return [
      {
        code: QuoteCode.XAU_USD,
        name: "Vàng thế giới",
        buy: xau.buy,
        sell: null,
        unit: Unit.USD_OZ,
      },
    ];
  };
}
```

**`src/modules/prices/sources/yahoo.source.ts`**

```ts
import { z } from "zod";
import { Market, type Quote, QuoteCode, Unit } from "../prices.types";
import { BaseSource } from "./base-source";

const Body = z.object({
  chart: z.object({
    result: z.array(z.object({ meta: z.object({ regularMarketPrice: z.number() }) })).min(1),
  }),
});

/** Giá vàng tương lai COMEX (GC=F), sát giá spot. Yahoo chặn request không có User-Agent. */
export class YahooSource extends BaseSource {
  readonly name = "yahoo";
  readonly market = Market.WORLD;

  protected load = async (): Promise<Quote[]> => {
    const body = await this.getJson("https://query1.finance.yahoo.com/v8/finance/chart/GC=F", Body);
    const price = body.chart.result[0]?.meta.regularMarketPrice ?? 0;
    return [
      { code: QuoteCode.XAU_USD, name: "Vàng thế giới", buy: price, sell: null, unit: Unit.USD_OZ },
    ];
  };
}
```

**`src/modules/prices/sources/index.ts`**

```ts
import type { PriceSource } from "../prices.types";
import { GoldApiSource } from "./gold-api.source";
import { VangTodayWorldSource } from "./vang-today.source";
import { YahooSource } from "./yahoo.source";

/**
 * Tất cả nguồn giá. Thêm nguồn mới = thêm 1 dòng.
 * Trong cùng một market, đứng trước = ưu tiên thử trước.
 */
export const allSources = (): PriceSource[] => [
  // world
  new GoldApiSource(),
  new YahooSource(),
  new VangTodayWorldSource(),
];
```

**`src/modules/prices/fallback.ts`**

```ts
import { logger } from "@/config/logger";
import { AllSourcesFailedError } from "@/errors";
import type { PriceSource, Quote } from "./prices.types";

/** Thử lần lượt từng nguồn theo thứ tự ưu tiên, trả kết quả của nguồn đầu tiên thành công. */
export const fetchFirstOk = async (
  sources: PriceSource[],
): Promise<{ source: string; quotes: Quote[] }> => {
  const errors: string[] = [];
  for (const source of sources) {
    try {
      const quotes = await source.fetch();
      if (quotes.length === 0) throw new Error("empty result");
      return { source: source.name, quotes };
    } catch (err) {
      const msg = `${source.name}: ${err instanceof Error ? err.message : String(err)}`;
      logger.warn(msg);
      errors.push(msg);
    }
  }
  throw new AllSourcesFailedError(errors);
};
```

**`src/modules/prices/prices.service.ts`**

```ts
import { fetchFirstOk } from "./fallback";
import type { Market, PriceSource, Snapshot } from "./prices.types";

export class PriceService {
  constructor(private readonly sources: PriceSource[]) {}

  get = async (market: Market): Promise<Snapshot> => {
    const candidates = this.sources.filter((s) => s.market === market);
    const { source, quotes } = await fetchFirstOk(candidates);
    return { market, source, fetchedAt: new Date(), quotes };
  };
}
```

<details><summary><code>tests/fallback.test.ts</code></summary>

```ts
import { describe, expect, it } from "vitest";
import { AllSourcesFailedError } from "@/errors";
import { fetchFirstOk } from "@/modules/prices/fallback";
import { fakeSource, xau } from "./helpers";

describe("fetchFirstOk", () => {
  it("nguồn 1 sống -> dùng nguồn 1, không gọi nguồn 2", async () => {
    const a = fakeSource("a", [xau(1)]);
    const b = fakeSource("b", [xau(2)]);
    expect(await fetchFirstOk([a, b])).toMatchObject({ source: "a" });
    expect(b.fetch).not.toHaveBeenCalled();
  });

  it("nguồn 1 sập -> chuyển sang nguồn 2", async () => {
    const res = await fetchFirstOk([fakeSource("a", new Error("down")), fakeSource("b", [xau(2)])]);
    expect(res).toMatchObject({ source: "b", quotes: [{ buy: 2 }] });
  });

  it("nguồn trả mảng rỗng -> coi như lỗi", async () => {
    const res = await fetchFirstOk([fakeSource("a", []), fakeSource("b", [xau(2)])]);
    expect(res.source).toBe("b");
  });

  it("tất cả sập -> AllSourcesFailedError kèm lý do từng nguồn", async () => {
    const p = fetchFirstOk([fakeSource("a", new Error("x")), fakeSource("b", new Error("y"))]);
    await expect(p).rejects.toBeInstanceOf(AllSourcesFailedError);
    await expect(p).rejects.toMatchObject({ statusCode: 503, details: ["a: x", "b: y"] });
  });
});
```

</details>

<details><summary><code>tests/prices.test.ts</code></summary>

```ts
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "@/app";
import { ErrorCode } from "@/errors";
import { PriceService } from "@/modules/prices/prices.service";
import { Market } from "@/modules/prices/prices.types";
import { fakeSource, xau } from "./helpers";

const appWith = (...sources: Parameters<typeof fakeSource>[]) =>
  createApp({ priceService: new PriceService(sources.map((s) => fakeSource(...s))) });

describe("GET /api/prices/:market", () => {
  it("trả giá từ nguồn", async () => {
    const res = await request(appWith(["a", [xau(3500)]])).get("/api/prices/world");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ market: Market.WORLD, source: "a", quotes: [{ buy: 3500 }] });
  });

  it("market lạ -> 422", async () => {
    const res = await request(appWith()).get("/api/prices/mars");
    expect(res.status).toBe(422);
  });
});

describe("xoay nguồn qua API", () => {
  it("nguồn 1 sập -> lấy nguồn 2", async () => {
    const res = await request(appWith(["a", new Error("down")], ["b", [xau(1)]])).get(
      "/api/prices/world",
    );
    expect(res.body.source).toBe("b");
  });

  it("tất cả nguồn sập -> 503", async () => {
    const res = await request(appWith(["a", new Error("down")])).get("/api/prices/world");
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe(ErrorCode.SOURCES_UNAVAILABLE);
  });
});
```

</details>

<details><summary><code>tests/sources.test.ts</code></summary>

```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { GoldApiSource } from "@/modules/prices/sources/gold-api.source";
import { VangTodayWorldSource } from "@/modules/prices/sources/vang-today.source";
import { YahooSource } from "@/modules/prices/sources/yahoo.source";
import { QuoteCode, Unit } from "@/modules/prices/prices.types";
import { mockFetchJson } from "./helpers";

afterEach(() => vi.restoreAllMocks());

describe("gold-api.com", () => {
  it("chuẩn hoá về XAU_USD", async () => {
    mockFetchJson({ price: 3591.55, symbol: "XAU" });
    expect(await new GoldApiSource(1000).fetch()).toEqual([
      {
        code: QuoteCode.XAU_USD,
        name: "Vàng thế giới",
        buy: 3591.55,
        sell: null,
        unit: Unit.USD_OZ,
      },
    ]);
  });

  it("HTTP 500 -> ném lỗi", async () => {
    mockFetchJson({}, 500);
    await expect(new GoldApiSource(1000).fetch()).rejects.toThrow("HTTP 500");
  });

  it("data rác (thiếu price) -> ném lỗi", async () => {
    mockFetchJson({ hello: "world" });
    await expect(new GoldApiSource(1000).fetch()).rejects.toThrow();
  });
});

describe("yahoo", () => {
  it("đọc regularMarketPrice", async () => {
    mockFetchJson({ chart: { result: [{ meta: { regularMarketPrice: 3590.6 } }] } });
    expect(await new YahooSource(1000).fetch()).toMatchObject([
      { code: QuoteCode.XAU_USD, buy: 3590.6 },
    ]);
  });
});

describe("vang.today (world)", () => {
  it("đọc XAUUSD", async () => {
    mockFetchJson({ success: true, prices: { XAUUSD: { buy: 3590.25, sell: 0 } } });
    expect(await new VangTodayWorldSource(1000).fetch()).toMatchObject([{ buy: 3590.25 }]);
  });

  it("thiếu XAUUSD -> ném lỗi", async () => {
    mockFetchJson({ success: true, prices: {} });
    await expect(new VangTodayWorldSource(1000).fetch()).rejects.toThrow("no valid quotes");
  });
});
```

</details>

[← README](README.md) · [Phase 2: Giá VN, cache, tự cập nhật →](02-GIA-VN-CACHE-TU-DONG.md)
