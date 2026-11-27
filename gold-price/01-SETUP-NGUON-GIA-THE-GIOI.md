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

Phần này **không có code đáp án**, chỉ mô tả. Mỗi bước gồm:

- **Mục tiêu**: làm xong thì gọi được cái gì.
- **Luồng chạy**: một request đi qua những hàm nào.
- **Từng file**, theo đúng thứ tự viết (file được import viết trước). Mỗi hàm/class ghi:
  - **Nhận**: tham số, kiểu gì.
  - **Trả về**: kiểu gì, ví dụ giá trị.
  - **Ném lỗi**: khi nào.
  - **Làm thế nào**: các bước cần làm, dùng API/kỹ thuật gì.
- **Cạm bẫy** và **Test cần viết**.

Bí quá thì mở Phần 2 cùng bước.

<a id="p1-b1"></a>

## Bước 1. Khung server

**Mục tiêu:** `GET /health` → `200 { status: "ok", uptime }`. Route không tồn tại → `404 { error: { code: "NOT_FOUND", ... } }`.

**Luồng chạy:**

```
request → helmet → cors → healthRouter ──(khớp)──→ trả JSON
                              └─(không khớp)→ notFoundHandler → NotFoundError → errorHandler → 404 JSON
```

`.env.example` ở bước này chỉ cần 4 biến: `NODE_ENV`, `PORT`, `LOG_LEVEL`, `CORS_ORIGIN` (bản đầy đủ ở 0.2 vẫn chạy được, biến thừa bị bỏ qua).

### 1.1. `src/config/env.ts`: export `env`

- **Nhận:** `process.env` (mọi giá trị đều là chuỗi hoặc `undefined`).
- **Trả về:** object `env` đã đúng kiểu, ví dụ `{ NODE_ENV: "development", PORT: 3000, LOG_LEVEL: "debug", CORS_ORIGIN: "*" }`. `PORT` là **số**, không phải chuỗi.
- **Lỗi:** env sai (ví dụ `PORT=abc`) → in lỗi dễ đọc rồi thoát process với mã 1.
- **Làm thế nào:**
  1. Khai báo hằng `schema` (Zod `z.object`) cho 4 biến, mỗi biến có `.default(...)`:
     - `NODE_ENV`: `z.enum` gồm `development`, `test`, `production`; mặc định `development`.
     - `PORT`: `z.coerce.number()` (env luôn là chuỗi), số nguyên dương; mặc định `3000`.
     - `LOG_LEVEL`: `z.enum` gồm các level của pino (`fatal` … `trace`) và `silent`; mặc định `info`.
     - `CORS_ORIGIN`: chuỗi; mặc định `"*"`.
  2. `parsed = schema.safeParse(process.env)`.
  3. Không thành công → `console.error` kèm `z.prettifyError(...)`, rồi `process.exit(1)`.
  4. Thành công → export `env = parsed.data`.
- **Vì sao:** config sai thì chết ngay lúc khởi động (fail fast). Các file khác import `env` là có kiểu sẵn.

### 1.2. `src/config/logger.ts`: export `logger`

- **Nhận:** `env.LOG_LEVEL`, `env.NODE_ENV`.
- **Trả về:** một instance `pino` với `level` lấy từ env.
- **Làm thế nào:** khi `development` thì thêm `transport` dùng `pino-pretty` (có màu); môi trường khác log JSON thuần.
- Test đặt `LOG_LEVEL=silent` (đã có trong `vitest.config.mts`).

### 1.3. `src/errors.ts`: `AppError`, `NotFoundError`

**`class AppError extends Error`**

- **Nhận (constructor):** `statusCode: number`, `message: string`, `code = "APP_ERROR"`, `details?: unknown`.
- **Là gì:** lỗi "biết trước", mang sẵn HTTP status. Code nghiệp vụ chỉ cần `throw`, error handler đọc `statusCode`, `code`, `details` để trả về.
- **Làm thế nào:**
  - Khai báo 3 field `readonly`.
  - Gọi `super(message)`.
  - Đặt `this.name = new.target.name` để log hiện đúng tên lớp con.

**`class NotFoundError extends AppError`**

- **Nhận:** `message` (mặc định `"Not found"`).
- **Làm thế nào:** gọi constructor cha với status `404`, code `"NOT_FOUND"`.

### 1.4. `src/middleware/error-handler.ts`: `notFoundHandler`, `errorHandler`

**`notFoundHandler(req, res, next)`**

- Đặt **sau mọi route**. Request rơi xuống tới đây nghĩa là không route nào khớp.
- **Làm thế nào:** gọi `next(...)` với một `NotFoundError`, message ghi rõ method và path của request (`req.method`, `req.path`).

**`errorHandler(err, req, res, next)`**

- **Nhận:** đủ **4 tham số**. Express nhận ra error middleware nhờ số tham số, thiếu 1 cái là handler không bao giờ được gọi.
- **Trả về:** JSON luôn theo một dạng `{ error: { code, message, details? } }`.
- **Làm thế nào:** kiểm tra `instanceof` theo thứ tự, gặp loại nào thì trả rồi `return`:

| Loại lỗi | Status | `code` | `details` |
| --- | --- | --- | --- |
| `ZodError` (params/query sai) | 422 | `VALIDATION_ERROR` | `err.issues` đổi thành `[{ path: "market", message: "..." }]` (path nối bằng `.`) |
| `AppError` (và lớp con) | `err.statusCode` | `err.code` | `err.details` |
| Lỗi khác (bug) | 500 | `INTERNAL_ERROR` | không trả; `logger.error` để mình xem |

- **Vì sao lỗi 500 không trả message gốc:** message của bug có thể lộ thông tin bên trong (đường dẫn file, câu SQL...).

### 1.5. `src/modules/health/health.routes.ts`: `healthRouter`

- Một `Router()` với route `GET /health`.
- Route này trả `{ status: "ok", uptime: process.uptime() }`.

### 1.6. `src/app.ts`: `createApp()`

- **Nhận:** chưa nhận gì (bước 2 sẽ nhận `deps`).
- **Trả về:** Express app, **chưa listen**.
- **Làm thế nào:** `app.use` theo đúng thứ tự (Express chạy từ trên xuống):
  1. `app.disable("x-powered-by")`
  2. `helmet()`
  3. `cors(...)`: `CORS_ORIGIN` là `"*"` thì `origin: true`, ngược lại tách theo dấu phẩy thành mảng
  4. các router
  5. `notFoundHandler`
  6. `errorHandler` (luôn cuối cùng)

### 1.7. `src/server.ts`

- Không export gì. Đây là file `pnpm dev` chạy.
- **Làm thế nào:**
  1. `createApp().listen(env.PORT, ...)`, giữ lại biến `server`. Callback của `listen` gọi `logger.info` báo cổng đang nghe.
  2. Viết `shutdown(signal)`:
     - Đầu tiên `logger.info` kèm `signal`.
     - `server.close(cb)`: ngừng nhận request mới, chờ request đang chạy xong. Trong `cb` gọi `process.exit(0)`.
     - Đặt thêm một `setTimeout` 10 giây để ép `process.exit(1)` nếu đóng mãi không xong. Gọi `.unref()` để timer này không giữ process sống.
  3. `process.on("SIGTERM")` và `process.on("SIGINT")` gọi `shutdown`.

**Ý chính:**

- Tách `app.ts` (tạo app) khỏi `server.ts` (listen) → test gọi `createApp()` bằng supertest, không cần mở cổng.
- Express 5 tự chuyển lỗi trong handler `async` tới `errorHandler` → không cần `try/catch` hay hàm bọc handler.

**Test (`tests/app.test.ts`):** `/health` → 200, `body.status = "ok"`; `/khong-co` → 404, `body.error.code = "NOT_FOUND"`.

<a id="p1-b2"></a>

## Bước 2. Core `BaseSource` + 1 nguồn

**Mục tiêu:** `GET /api/prices/world` trả giá từ gold-api.com. Quan trọng hơn: dựng **khung chung** để sau này thêm nguồn chỉ cần viết 1 class nhỏ.

**Luồng chạy:**

```
GET /api/prices/world
 → pricesRouter: validate "world" bằng MarketSchema      (sai → ZodError → 422)
 → PriceService.get("world")                              (chọn nguồn của market)
 → GoldApiSource.fetch()            ← BaseSource viết sẵn
     → this.load()                  ← GoldApiSource tự viết
         → this.getJson(url, Body)  ← BaseSource viết sẵn
             → fetchJson(url, timeoutMs)   → gọi HTTP thật
             → Body.parse(json)            (sai format → ném lỗi)
         → đổi về Quote[]
     → lọc giá rác; không còn giá nào → ném lỗi
 → bọc thành Snapshot → res.json(...)
```

### 2.1. `src/config/env.ts`

Thêm biến `SOURCE_TIMEOUT_MS`: `z.coerce`, số nguyên dương, mặc định `5000`. `.env.example` thêm dòng `SOURCE_TIMEOUT_MS=5000`.

### 2.2. `src/lib/http.ts`: `fetchJson(url, timeoutMs, init?)`

- **Nhận:**
  - `url: string`
  - `timeoutMs: number`: quá thời gian này thì huỷ request.
  - `init?: RequestInit`: tuỳ chọn thêm cho `fetch`, chủ yếu là `headers`. Mặc định `{}`.
- **Trả về:** `Promise<unknown>`, là JSON đã parse nhưng **chưa kiểm tra kiểu**. Cố ý để `unknown` để người gọi buộc phải validate (bằng Zod) mới dùng được.
- **Ném lỗi khi:**
  - quá timeout
  - lỗi mạng
  - status không phải 2xx: message dạng `HTTP <status> from <url>` (test kiểm tra có chuỗi `HTTP 500`)
  - body không phải JSON
- **Làm thế nào:**
  1. Gọi `fetch` có sẵn của Node (không cần axios), trải `init` vào options.
  2. Thêm header `User-Agent` mặc định (đáp án dùng `Mozilla/5.0 gold-price-server`). Gộp với `init.headers` (đặt sau) để người gọi ghi đè được.
  3. Truyền `signal: AbortSignal.timeout(timeoutMs)` (đặt sau `init`) để tự huỷ khi quá giờ.
  4. Kiểm tra `res.ok`, sai thì ném lỗi.
  5. Trả về `res.json()`.
- **Lưu ý:** `fetch` chỉ ném lỗi khi **mạng** lỗi. Status 500 vẫn "thành công" nên phải tự kiểm tra `res.ok`.

### 2.3. `src/modules/prices/prices.types.ts`: các kiểu dùng chung

Chỉ có kiểu, không có logic.

| Tên | Là gì | Ý nghĩa |
| --- | --- | --- |
| `MarketSchema` | `z.enum` gồm `"world"` | Validate `:market` trên URL |
| `Market` | kiểu suy ra từ `MarketSchema` (`z.infer`) | Không phải khai báo 2 lần |
| `Quote` | interface | **Dạng chuẩn** của 1 dòng giá, mọi nguồn đều phải trả về dạng này |
| `PriceSource` | interface: `name`, `market` (readonly), `fetch(): Promise<Quote[]>` | Thứ duy nhất service biết về một nguồn |
| `Snapshot` | interface: `market`, `source` (tên nguồn), `fetchedAt: Date`, `quotes: Quote[]` | Kết quả 1 lần lấy giá, chính là thứ trả cho web |

Các field của `Quote`:

| Field | Kiểu | Ví dụ |
| --- | --- | --- |
| `code` | `string` | mã chuẩn của mình: `XAU_USD`, `SJC_BAR`, `RING_9999` |
| `name` | `string` | `"Vàng thế giới"` |
| `buy` | `number` | `3591.55` |
| `sell` | `number \| null` | giá thế giới chỉ có 1 giá → `null` |
| `unit` | `"USD/oz" \| "VND/luong"` | |

### 2.4. `src/modules/prices/sources/base-source.ts`: ★ `abstract class BaseSource implements PriceSource`

Lớp con chỉ cần khai báo `name`, `market` và viết `load()`. Timeout, kiểm tra format, lọc giá rác: base lo hết.

| Thành viên | Ai viết | Nhận | Trả về | Ném lỗi |
| --- | --- | --- | --- | --- |
| `name`, `market` (abstract, readonly) | lớp con | | `string`, `Market` | |
| constructor | base | `timeoutMs`, mặc định `env.SOURCE_TIMEOUT_MS` (test truyền `1000`); lưu thành field `protected readonly timeoutMs` | | |
| `load()` (protected, abstract) | **lớp con** | không | `Promise<Quote[]>` chưa lọc | lỗi mạng, lỗi format |
| `fetch()` | base | không | `Promise<Quote[]>`, **chắc chắn có ít nhất 1 giá hợp lệ** | lỗi từ `load()`, hoặc `"no valid quotes"` |
| `getJson(url, schema, init?)` (protected) | base | URL, schema Zod, init | dữ liệu đã đúng kiểu của schema | lỗi từ `fetchJson`, `ZodError` |

**Làm thế nào:**

- **`fetch()`:**
  1. Gọi `load()`.
  2. Lọc bỏ quote không hợp lệ. Hợp lệ khi:
     - `buy` là số hữu hạn và > 0;
     - `sell` là `null` hoặc là số hữu hạn > 0.
  3. Không còn dòng nào → ném `Error("no valid quotes")` (test kiểm tra đúng chuỗi này). Vậy "200 OK nhưng không có giá" cũng tính là lỗi.
  4. Còn thì trả về.
- **2 hàm phụ ở cuối file** (không export), dùng ở bước lọc của `fetch()`:
  - `isPositive(n)`: nhận `number`, trả `true` khi là số hữu hạn (`Number.isFinite`) và > 0.
  - `isValidQuote(q)`: nhận `Quote`, trả `true` khi `buy` qua `isPositive` và `sell` là `null` hoặc qua `isPositive`. `fetch()` dùng nó làm hàm lọc.
- **`getJson()`:**
  - Gọi `fetchJson` với `this.timeoutMs`, rồi `schema.parse(...)` kết quả.
  - Kiểu trả về là `z.infer<S>`, với `S extends z.ZodType`. Nhờ vậy lớp con nhận dữ liệu đã có kiểu.

**Vì sao:**

- **Validate dữ liệu nguồn:** dữ liệu từ ngoài không đáng tin. Nguồn đổi format thì ném lỗi ngay (để bước 3 chuyển nguồn khác), không trả rác cho web.
- **Interface vs class gốc:** `PriceService` chỉ biết interface `PriceSource`. `BaseSource` là khung tiện lợi cài sẵn interface đó (Template Method: `fetch` cố định các bước, chỉ `load` để lớp con viết). Không bắt buộc kế thừa: test dùng object giả `{ name, market, fetch }`.

### 2.5. `src/modules/prices/sources/gold-api.source.ts`: `GoldApiSource extends BaseSource`

- **API:** `GET https://api.gold-api.com/price/XAU`, trả về dạng `{ "price": 3591.55, "symbol": "XAU", ... }`.
- `name = "gold-api.com"`, `market = "world"`.
- **Schema:** hằng `Body` ở đầu file, chỉ khai báo field mình dùng: `price` là số.
- **`load()`:** `this.getJson(<url>, Body)`.
- **Trả về:** mảng 1 phần tử `{ code: "XAU_USD", name: "Vàng thế giới", buy: price, sell: null, unit: "USD/oz" }`.

### 2.6. `src/modules/prices/sources/index.ts`: `allSources()`

- **Nhận:** không.
- **Trả về:** `PriceSource[]`, mỗi lần gọi tạo instance mới. Hiện chỉ có `GoldApiSource`.
- Trong cùng một market, **đứng trước = ưu tiên thử trước** (bước 3 dùng). Thêm nguồn = thêm 1 dòng.

### 2.7. `src/modules/prices/prices.service.ts`: `class PriceService`

- **Constructor nhận:** `sources: PriceSource[]`.
- **`get(market)` trả về:** `Promise<Snapshot>`.
- **Làm thế nào (tạm thời, bước 3 sẽ đổi):**
  1. Tìm nguồn **đầu tiên** có `market` khớp (`find`). Không có → ném `Error` thường (thành 500).
  2. Gọi `fetch()` của nguồn đó.
  3. Trả `{ market, source: <tên nguồn>, fetchedAt: new Date(), quotes }`.

### 2.8. `src/modules/prices/prices.routes.ts`: `pricesRouter(service)`

- **Nhận:** `service: PriceService`, truyền từ ngoài vào chứ không tự tạo.
- **Trả về:** một Express `Router`.
- **Route `GET /prices/:market`:**
  1. `MarketSchema.parse(req.params.market)`. Giá trị lạ như `"mars"` → `ZodError` → `errorHandler` tự trả 422.
  2. `res.json(await service.get(market))`. Lỗi trong service cũng tự rơi về `errorHandler`.

### 2.9. `src/app.ts`: `createApp(deps?)`

- **Nhận:** `deps: AppDeps`, với `AppDeps` là interface (export) `{ priceService: PriceService }`. Không truyền thì giá trị mặc định của tham số là `{ priceService: new PriceService(allSources()) }`.
- **Thêm:** gắn `pricesRouter(deps.priceService)` dưới prefix `/api`, sau `healthRouter`, trước `notFoundHandler`.
- **Vì sao truyền vào (DI):**
  - Chạy thật: không truyền gì, dùng nguồn thật.
  - Test: truyền service dùng nguồn giả, không gọi mạng.

**Cạm bẫy:**

- Test gọi API thật → chậm, lúc pass lúc fail. Giả `fetch` toàn cục bằng `vi.spyOn(globalThis, "fetch")`, cho nó trả về một `new Response(JSON.stringify(body), { status })`.
- Quên `vi.restoreAllMocks()` trong `afterEach` → mock của test này lọt sang test khác.

**Test:**

- `tests/helpers.ts`, 3 hàm dùng lại cho các bước sau:
  - `xau(price)`: tạo 1 `Quote` `XAU_USD` (`name` `"Vàng thế giới"`, `buy = price`, `sell: null`, `unit: "USD/oz"`).
  - `fakeSource(name, result, market = "world")`: nguồn giả; `result` là `Quote[]` thì trả về, là `Error` thì ném. `fetch` là `vi.fn` để đếm số lần gọi.
  - `mockFetchJson(body, status = 200)`: giả `fetch` toàn cục.
- `base-source.test.ts`:
  - viết lớp con `TestSource` (`name = "test"`, `market = "world"`): constructor nhận mảng `Quote` rồi gọi `super(1000)`, `load()` trả đúng mảng đó;
  - `[giá 0, NaN, 3500]` → chỉ còn 3500;
  - chỉ có giá âm (`-1`) → ném `"no valid quotes"`.
- `sources.test.ts`:
  - `afterEach(() => vi.restoreAllMocks())`;
  - gold-api đúng format → đúng `Quote` (so khớp toàn bộ object);
  - HTTP 500 → ném `"HTTP 500"`;
  - thiếu `price` → ném.
- `prices.test.ts`, có hàm phụ `appWith(...sources)`: mỗi phần tử là bộ tham số của `fakeSource`, trả về `createApp({ priceService })` với service dùng các nguồn giả đó:
  - `/api/prices/world` → 200, đúng `market`, `source`, `quotes`;
  - `/api/prices/mars` → 422.

<a id="p1-b3"></a>

## Bước 3. Xoay nguồn (fallback)

**Mục tiêu:** world có 3 nguồn. Nguồn 1 sập → tự dùng nguồn 2 → nguồn 3. Sập hết → `503 SOURCES_UNAVAILABLE`, kèm lý do từng nguồn.

**Luồng chạy:**

```
PriceService.get("world")
 → lọc nguồn market "world": [GoldApi, Yahoo, VangTodayWorld]
 → fetchFirstOk([...])
     GoldApi.fetch()  ✗ → ghi lại "gold-api.com: HTTP 500 from <url>", thử tiếp
     Yahoo.fetch()    ✓ → trả { source: "yahoo", quotes }    (VangToday không bị gọi)
     (cả 3 đều ✗)     → ném AllSourcesFailedError([3 lý do]) → 503
```

### 3.1. `src/errors.ts`: thêm `AllSourcesFailedError extends AppError`

- **Nhận:** `details: string[]`, ví dụ `["gold-api.com: HTTP 500 from https://api.gold-api.com/price/XAU", "yahoo: The operation was aborted due to timeout"]`.
- **Làm thế nào:** gọi constructor cha với status `503`, message `"All price sources failed"`, code `"SOURCES_UNAVAILABLE"`, `details`.
- `errorHandler` đã xử lý mọi `AppError` → **không cần sửa** handler.

### 3.2. `src/modules/prices/sources/vang-today.source.ts`: `VangTodayWorldSource`

- **API:** `GET https://www.vang.today/api/prices`, trả về dạng:

```json
{ "success": true, "prices": { "XAUUSD": { "buy": 3590.25, "sell": 0 }, "SJL1L10": { "buy": 130000000, "sell": 135000000 }, "...": {} } }
```

- `name = "vang.today"`, `market = "world"`.
- **3 hằng ở đầu file** (bước 4 dùng lại cho nguồn `vn`):
  - `URL`: địa chỉ API ở trên.
  - `Item`: object có `buy`, `sell` là số.
  - `Body`: `success` phải đúng bằng `true` (`z.literal`); `prices` là object có key động → `z.record(<key chuỗi>, Item)`.
- **`load()`:**
  - `this.getJson(URL, Body)`, lấy `prices.XAUUSD`.
  - Không có → trả `[]`. Base sẽ biến thành lỗi `"no valid quotes"`.
  - Có → 1 `Quote` `XAU_USD` (`name`, `unit` giống gold-api), `buy` lấy từ `XAUUSD.buy`, `sell: null` (API trả `sell: 0`).

### 3.3. `src/modules/prices/sources/yahoo.source.ts`: `YahooSource`

- **API:** `GET https://query1.finance.yahoo.com/v8/finance/chart/GC=F`, trả về dạng `{ "chart": { "result": [ { "meta": { "regularMarketPrice": 3590.6 } } ] } }`.
- `name = "yahoo"`, `market = "world"`.
- **Schema:** hằng `Body`; `chart.result` là mảng object có `meta.regularMarketPrice` (số), ít nhất 1 phần tử (`.min(1)`).
- **`load()`:**
  - `this.getJson(<url>, Body)` (URL viết thẳng trong lời gọi, giống gold-api).
  - Đọc `regularMarketPrice` của phần tử đầu → 1 `Quote` `XAU_USD` (`name`, `unit`, `sell: null` giống gold-api).
  - Do bật `noUncheckedIndexedAccess`, TS coi `result[0]` có thể `undefined` → dùng `?.` và mặc định `0`. Giá 0 sẽ bị base lọc thành lỗi.

### 3.4. `src/modules/prices/sources/index.ts`

Trong `allSources()`, thêm 2 nguồn mới sau `GoldApiSource`. Thứ tự hiện tại là GoldApi → Yahoo → VangTodayWorld, và đó cũng là thứ tự ưu tiên.

### 3.5. `src/modules/prices/fallback.ts`: `fetchFirstOk(sources)`

- **Nhận:** `sources: PriceSource[]`, **đã lọc đúng market**, xếp theo ưu tiên.
- **Trả về:** `Promise<{ source: string; quotes: Quote[] }>`: tên và giá của **nguồn đầu tiên thành công**.
- **Ném lỗi:** `AllSourcesFailedError` khi không nguồn nào thành công, kể cả khi `sources` rỗng.
- **Làm thế nào:**
  1. Tạo mảng `errors` rỗng.
  2. Duyệt `for...of` từng nguồn. Bọc mỗi lần gọi `fetch()` trong `try/catch`:
     - Thành công và mảng không rỗng → `return` ngay. Không gọi các nguồn sau.
     - Mảng rỗng → ném `"empty result"` ngay trong `try` để rơi xuống cùng nhánh `catch` (phòng nguồn không kế thừa `BaseSource`). Vì vậy `details` của lỗi 503 có thể có dòng kiểu `"pnj: empty result"`.
     - Lỗi → tạo chuỗi `"<tên nguồn>: <message lỗi>"` (lỗi không phải `Error` thì dùng `String(err)`), `logger.warn`, đẩy vào `errors`, thử nguồn kế.
  3. Hết vòng lặp → ném `AllSourcesFailedError(errors)`.
- **Vì sao tuần tự, không song song (`Promise.any`):** song song nhanh hơn khi nguồn 1 chậm, nhưng **mỗi lần gọi đốt lượt của mọi nguồn**. Từ [bước 6](02-GIA-VN-CACHE-TU-DONG.md#p1-b6) chỉ gọi ~1 lần/giờ nên tuần tự là đủ.

### 3.6. `src/modules/prices/prices.service.ts`: sửa `get()`

- Thay "tìm 1 nguồn" bằng "lọc **mọi** nguồn có market khớp" (`filter` thay vì `find`).
- Đưa danh sách đó vào `fetchFirstOk`.
- Lấy `source`, `quotes` trả về để bọc thành `Snapshot` (`fetchedAt` vẫn là `new Date()`).

**Cạm bẫy:**

- Yahoo trả 429 nếu thiếu header `User-Agent`. Header này đã đặt trong `fetchJson` ở bước 2.
- Nguồn trả 200 nhưng không có giá → `BaseSource` đã biến thành lỗi → fallback vẫn chuyển nguồn.

**Test (`fallback.test.ts`):**

- nguồn 1 OK → `source: "a"`, và `fetch` của nguồn 2 **không** được gọi;
- nguồn 1 ném lỗi → trả nguồn 2;
- nguồn 1 trả `[]` → trả nguồn 2;
- tất cả lỗi → `AllSourcesFailedError`, `statusCode` 503, `details` = `["a: x", "b: y"]`.

**Test (`prices.test.ts`)**, thêm nhóm "xoay nguồn qua API" (dùng `appWith`):

- nguồn `a` ném lỗi, nguồn `b` OK → `body.source = "b"`;
- chỉ có 1 nguồn và nó sập → 503, `error.code = "SOURCES_UNAVAILABLE"`.

**Test (`sources.test.ts`)**, thêm:

- yahoo: response có `regularMarketPrice` 3590.6 → `[{ code: "XAU_USD", buy: 3590.6 }]`;
- vang.today (world): có `XAUUSD` → `buy` đúng;
- vang.today (world): `prices` rỗng → ném `"no valid quotes"`.

---

<a id="loi-hay-gap"></a>

# LỖI HAY GẶP (PHASE 1)

| Triệu chứng | Nguyên nhân | Sửa |
| --- | --- | --- |
| `tsx: not found` / `vitest: not found` | Chưa chạy lệnh cài ở [0.3](#buoc-0) | Chạy lại đúng lệnh đó |
| `ERR_PNPM_IGNORED_BUILDS ... esbuild` | Thiếu `pnpm-workspace.yaml` (`allowBuilds`) | Tạo file theo 0.2 rồi `pnpm install` |
| Yahoo trả 429 | Thiếu `User-Agent` | Đặt header trong `fetchJson` |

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
  constructor(message = "Not found") {
    super(404, message, "NOT_FOUND");
  }
}
```

**`src/middleware/error-handler.ts`**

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
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Internal server error" } });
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

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN === "*" ? true : env.CORS_ORIGIN.split(",") }));

  app.use(healthRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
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
export async function fetchJson(url: string, timeoutMs: number, init: RequestInit = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { "User-Agent": "Mozilla/5.0 gold-price-server", ...init.headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return (await res.json()) as unknown;
}
```

**`src/modules/prices/prices.types.ts`**

```ts
import { z } from "zod";

export const MarketSchema = z.enum(["world"]);
export type Market = z.infer<typeof MarketSchema>;

/** Một dòng giá đã chuẩn hoá, nguồn nào cũng phải trả về dạng này. */
export interface Quote {
  code: string; // XAU_USD, SJC_BAR, RING_9999
  name: string;
  buy: number;
  sell: number | null; // giá thế giới chỉ có 1 giá -> null
  unit: "USD/oz" | "VND/luong";
}

/** Thứ duy nhất service cần biết về một nguồn. */
export interface PriceSource {
  readonly name: string;
  readonly market: Market;
  fetch(): Promise<Quote[]>;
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
 * Thêm nguồn mới: kế thừa class này, khai báo `name`, `market`, viết `load()`.
 * Timeout, kiểm tra format, lọc giá rác: base lo hết.
 */
export abstract class BaseSource implements PriceSource {
  abstract readonly name: string;
  abstract readonly market: Market;

  constructor(protected readonly timeoutMs: number = env.SOURCE_TIMEOUT_MS) {}

  /** Lớp con viết: gọi API rồi chuyển về Quote[]. */
  protected abstract load(): Promise<Quote[]>;

  /** Service gọi hàm này. Không còn giá hợp lệ nào thì ném lỗi để chuyển nguồn khác. */
  async fetch(): Promise<Quote[]> {
    const quotes = (await this.load()).filter(isValidQuote);
    if (quotes.length === 0) throw new Error("no valid quotes");
    return quotes;
  }

  /** GET JSON rồi kiểm tra bằng schema Zod; sai format thì ném lỗi. */
  protected async getJson<S extends z.ZodType>(
    url: string,
    schema: S,
    init?: RequestInit,
  ): Promise<z.infer<S>> {
    return schema.parse(await fetchJson(url, this.timeoutMs, init));
  }
}

const isPositive = (n: number) => Number.isFinite(n) && n > 0;
const isValidQuote = (q: Quote) => isPositive(q.buy) && (q.sell === null || isPositive(q.sell));
```

**`src/modules/prices/sources/gold-api.source.ts`**

```ts
import { z } from "zod";
import type { Quote } from "../prices.types";
import { BaseSource } from "./base-source";

const Body = z.object({ price: z.number() });

export class GoldApiSource extends BaseSource {
  readonly name = "gold-api.com";
  readonly market = "world";

  protected async load(): Promise<Quote[]> {
    const body = await this.getJson("https://api.gold-api.com/price/XAU", Body);
    return [
      { code: "XAU_USD", name: "Vàng thế giới", buy: body.price, sell: null, unit: "USD/oz" },
    ];
  }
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
export function allSources(): PriceSource[] {
  return [new GoldApiSource()];
}
```

**`src/modules/prices/prices.service.ts`**

```ts
import type { Market, PriceSource, Snapshot } from "./prices.types";

export class PriceService {
  constructor(private readonly sources: PriceSource[]) {}

  async get(market: Market): Promise<Snapshot> {
    const source = this.sources.find((s) => s.market === market);
    if (!source) throw new Error(`No source for ${market}`);
    const quotes = await source.fetch();
    return { market, source: source.name, fetchedAt: new Date(), quotes };
  }
}
```

**`src/modules/prices/prices.routes.ts`**

```ts
import { Router } from "express";
import type { PriceService } from "./prices.service";
import { MarketSchema } from "./prices.types";

export function pricesRouter(service: PriceService) {
  const router = Router();

  router.get("/prices/:market", async (req, res) => {
    const market = MarketSchema.parse(req.params.market);
    res.json(await service.get(market));
  });

  return router;
}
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

export function createApp(deps: AppDeps = { priceService: new PriceService(allSources()) }) {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN === "*" ? true : env.CORS_ORIGIN.split(",") }));

  app.use(healthRouter);
  app.use("/api", pricesRouter(deps.priceService));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
```

<details><summary><code>tests/helpers.ts</code></summary>

```ts
import { vi } from "vitest";
import type { Market, PriceSource, Quote } from "@/modules/prices/prices.types";

export const xau = (price: number): Quote => ({
  code: "XAU_USD",
  name: "Vàng thế giới",
  buy: price,
  sell: null,
  unit: "USD/oz",
});

/** Nguồn giả: trả `result`, hoặc ném lỗi nếu truyền Error. Đếm số lần gọi qua `fetch`. */
export function fakeSource(
  name: string,
  result: Quote[] | Error,
  market: Market = "world",
): PriceSource {
  return {
    name,
    market,
    fetch: vi.fn(async () => {
      if (result instanceof Error) throw result;
      return result;
    }),
  };
}

/** Giả `fetch` toàn cục trả về `body` (JSON) với status cho trước. */
export function mockFetchJson(body: unknown, status = 200) {
  return vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(JSON.stringify(body), { status }));
}
```

</details>

<details><summary><code>tests/base-source.test.ts</code></summary>

```ts
import { describe, expect, it } from "vitest";
import type { Quote } from "@/modules/prices/prices.types";
import { BaseSource } from "@/modules/prices/sources/base-source";
import { xau } from "./helpers";

/** Nguồn thử nghiệm: load() trả gì thì dùng nấy. */
class TestSource extends BaseSource {
  readonly name = "test";
  readonly market = "world";
  constructor(private readonly data: Quote[]) {
    super(1000);
  }
  protected async load() {
    return this.data;
  }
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
import { fakeSource, xau } from "./helpers";

const appWith = (...sources: Parameters<typeof fakeSource>[]) =>
  createApp({ priceService: new PriceService(sources.map((s) => fakeSource(...s))) });

describe("GET /api/prices/:market", () => {
  it("trả giá từ nguồn", async () => {
    const res = await request(appWith(["a", [xau(3500)]])).get("/api/prices/world");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ market: "world", source: "a", quotes: [{ buy: 3500 }] });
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
import { mockFetchJson } from "./helpers";

afterEach(() => vi.restoreAllMocks());

describe("gold-api.com", () => {
  it("chuẩn hoá về XAU_USD", async () => {
    mockFetchJson({ price: 3591.55, symbol: "XAU" });
    expect(await new GoldApiSource(1000).fetch()).toEqual([
      { code: "XAU_USD", name: "Vàng thế giới", buy: 3591.55, sell: null, unit: "USD/oz" },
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
  constructor(message = "Not found") {
    super(404, message, "NOT_FOUND");
  }
}

export class AllSourcesFailedError extends AppError {
  constructor(details: string[]) {
    super(503, "All price sources failed", "SOURCES_UNAVAILABLE", details);
  }
}
```

**`src/modules/prices/sources/vang-today.source.ts`**

```ts
import { z } from "zod";
import type { Quote } from "../prices.types";
import { BaseSource } from "./base-source";

const URL = "https://www.vang.today/api/prices";
const Item = z.object({ buy: z.number(), sell: z.number() });
const Body = z.object({ success: z.literal(true), prices: z.record(z.string(), Item) });

export class VangTodayWorldSource extends BaseSource {
  readonly name = "vang.today";
  readonly market = "world";

  protected async load(): Promise<Quote[]> {
    const { prices } = await this.getJson(URL, Body);
    const xau = prices.XAUUSD;
    if (!xau) return [];
    return [{ code: "XAU_USD", name: "Vàng thế giới", buy: xau.buy, sell: null, unit: "USD/oz" }];
  }
}
```

**`src/modules/prices/sources/yahoo.source.ts`**

```ts
import { z } from "zod";
import type { Quote } from "../prices.types";
import { BaseSource } from "./base-source";

const Body = z.object({
  chart: z.object({
    result: z.array(z.object({ meta: z.object({ regularMarketPrice: z.number() }) })).min(1),
  }),
});

/** Giá vàng tương lai COMEX (GC=F), sát giá spot. Yahoo chặn request không có User-Agent. */
export class YahooSource extends BaseSource {
  readonly name = "yahoo";
  readonly market = "world";

  protected async load(): Promise<Quote[]> {
    const body = await this.getJson("https://query1.finance.yahoo.com/v8/finance/chart/GC=F", Body);
    const price = body.chart.result[0]?.meta.regularMarketPrice ?? 0;
    return [{ code: "XAU_USD", name: "Vàng thế giới", buy: price, sell: null, unit: "USD/oz" }];
  }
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
export function allSources(): PriceSource[] {
  return [
    // world
    new GoldApiSource(),
    new YahooSource(),
    new VangTodayWorldSource(),
  ];
}
```

**`src/modules/prices/fallback.ts`**

```ts
import { logger } from "@/config/logger";
import { AllSourcesFailedError } from "@/errors";
import type { PriceSource, Quote } from "./prices.types";

/** Thử lần lượt từng nguồn theo thứ tự ưu tiên, trả kết quả của nguồn đầu tiên thành công. */
export async function fetchFirstOk(
  sources: PriceSource[],
): Promise<{ source: string; quotes: Quote[] }> {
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
}
```

**`src/modules/prices/prices.service.ts`**

```ts
import { fetchFirstOk } from "./fallback";
import type { Market, PriceSource, Snapshot } from "./prices.types";

export class PriceService {
  constructor(private readonly sources: PriceSource[]) {}

  async get(market: Market): Promise<Snapshot> {
    const candidates = this.sources.filter((s) => s.market === market);
    const { source, quotes } = await fetchFirstOk(candidates);
    return { market, source, fetchedAt: new Date(), quotes };
  }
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
import { PriceService } from "@/modules/prices/prices.service";
import { fakeSource, xau } from "./helpers";

const appWith = (...sources: Parameters<typeof fakeSource>[]) =>
  createApp({ priceService: new PriceService(sources.map((s) => fakeSource(...s))) });

describe("GET /api/prices/:market", () => {
  it("trả giá từ nguồn", async () => {
    const res = await request(appWith(["a", [xau(3500)]])).get("/api/prices/world");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ market: "world", source: "a", quotes: [{ buy: 3500 }] });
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
    expect(res.body.error.code).toBe("SOURCES_UNAVAILABLE");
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
import { mockFetchJson } from "./helpers";

afterEach(() => vi.restoreAllMocks());

describe("gold-api.com", () => {
  it("chuẩn hoá về XAU_USD", async () => {
    mockFetchJson({ price: 3591.55, symbol: "XAU" });
    expect(await new GoldApiSource(1000).fetch()).toEqual([
      { code: "XAU_USD", name: "Vàng thế giới", buy: 3591.55, sell: null, unit: "USD/oz" },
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
    expect(await new YahooSource(1000).fetch()).toMatchObject([{ code: "XAU_USD", buy: 3590.6 }]);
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
