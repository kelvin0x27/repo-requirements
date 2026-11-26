# Gold Price API — Hướng dẫn build từng bước

Server trả giá vàng (thế giới + Việt Nam) cho web. Lấy từ nhiều nguồn, nguồn này sập thì tự chuyển nguồn khác, cache 1 tiếng, tự cập nhật mỗi giờ, lưu lịch sử vào Postgres.

Stack giống `mini-app-server`: TypeScript + Express 5 + Zod + Vitest + Biome + pnpm. Code đáp án (Phần 2) **đã chạy thật**: mỗi bước đều qua `pnpm check`, `pnpm typecheck`, `pnpm test`, và đã gọi thử nguồn thật ngày 23/11/2026. Bước 8 đã build image Docker, chạy stack prod (app + Postgres) và lint workflow bằng `actionlint`.

Phiên bản đã thử: Node 22.14, pnpm 12.16, TypeScript 7.0, Vitest 5.1, Docker Compose v5.

## Mục lục

| Bước | Nội dung | Hướng dẫn | Đáp án |
| --- | --- | --- | --- |
| 0 | **Setup project** (config, thư viện, DB) | [Phần 0](#buoc-0) | |
| 1 | Khung server | [P1](#p1-b1) | [P2](#p2-b1) |
| 2 | Core `BaseSource` + 1 nguồn | [P1](#p1-b2) | [P2](#p2-b2) |
| 3 | Xoay nguồn (fallback) | [P1](#p1-b3) | [P2](#p2-b3) |
| 4 | Giá vàng VN | [P1](#p1-b4) | [P2](#p2-b4) |
| 5 | Cache 1 tiếng | [P1](#p1-b5) | [P2](#p2-b5) |
| 6 | Tự động cập nhật | [P1](#p1-b6) | [P2](#p2-b6) |
| 7 | Lịch sử giá (Postgres) | [P1](#p1-b7) | [P2](#p2-b7) |
| 8 | **CI/CD**: GitHub Actions + deploy lên VPS | [P1](#p1-b8) | [P2](#p2-b8) |
| ★ | **Cách thêm nguồn mới** | [Xem](#them-nguon) | |

Đơn giản trước, phức tạp sau: bước 1–4 chưa có cache, chưa có DB, bước 8 mới đụng tới server thật.

---

# PHẦN 0. TRƯỚC KHI BẮT ĐẦU

## Cách dùng

1. Đọc Phần 1 của bước N → tự code + tự viết test.
2. Chạy `pnpm check && pnpm typecheck && pnpm test`. Đỏ thì sửa.
3. Mở Phần 2 bước N so sánh → commit → sang bước N+1.

## Kết quả cuối cùng

| Endpoint | Trả về |
| --- | --- |
| `GET /health` | `{ status: "ok" }` |
| `GET /api/prices/world` | Giá XAU/USD hiện tại |
| `GET /api/prices/vn` | Giá vàng miếng SJC + nhẫn 9999 (VND/lượng) |
| `GET /api/prices/:market/history?days=7&code=SJC_BAR` | Lịch sử giá, cũ → mới |

```json
// GET /api/prices/vn
{
  "market": "vn",
  "source": "vang.today",
  "fetchedAt": "2026-11-23T03:19:38.768Z",
  "stale": false,
  "quotes": [
    { "code": "SJC_BAR", "name": "Vàng miếng SJC", "buy": 130000000, "sell": 135000000, "unit": "VND/luong" },
    { "code": "RING_9999", "name": "Nhẫn trơn 9999", "buy": 128800000, "sell": 134800000, "unit": "VND/luong" }
  ]
}
```

## Kiến trúc

```mermaid
flowchart LR
    W[Web] -->|GET /api/prices/vn| R[prices.routes]
    R --> S[PriceService]
    T[Scheduler mỗi 1h] -->|refresh| S
    S -->|còn hạn| C[(Cache RAM)]
    S -->|hết hạn| F[fetchFirstOk]
    F -->|1. thử| A[VangTodayVnSource]
    F -->|2. sập thì thử| B[PnjSource]
    S -->|có giá mới| H[(Postgres price_history)]
```

- **Source**: mỗi nguồn là 1 class kế thừa `BaseSource`, chỉ lo "gọi API + đổi về dạng chuẩn".
- **fetchFirstOk**: thử nguồn theo thứ tự ưu tiên, trả nguồn đầu tiên thành công.
- **PriceService**: cache + chống gọi trùng + trả giá cũ khi mọi nguồn sập.
- **Scheduler**: mỗi giờ gọi `refresh` → cache luôn nóng, nguồn bị gọi ~1 lần/giờ.

Cây thư mục cuối cùng:

```
src/
  app.ts, server.ts, errors.ts
  config/env.ts, logger.ts
  db/pool.ts, migrate.ts
  lib/http.ts
  middleware/error-handler.ts
  modules/health/health.routes.ts
  modules/prices/
    prices.types.ts      # Quote, PriceSource, Market
    prices.service.ts    # cache + fallback
    prices.routes.ts
    fallback.ts
    price-scheduler.ts
    history.repo.ts
    sources/
      base-source.ts     # ★ core chung
      index.ts           # ★ danh sách nguồn (thêm nguồn = thêm 1 dòng)
      gold-api.source.ts, yahoo.source.ts, vang-today.source.ts, pnj.source.ts
migrations/001_price_history.sql
tests/*.test.ts
.github/workflows/ci.yml, deploy.yml   # bước 8
Dockerfile, .dockerignore, docker-compose.prod.yml, Caddyfile   # bước 8
```

## Nguồn giá (đã kiểm tra 23/11/2026)

| Nguồn | Market | URL | Đơn vị gốc | Ghi chú |
| --- | --- | --- | --- | --- |
| gold-api.com | world | `https://api.gold-api.com/price/XAU` | USD/oz | Free, không cần key |
| Yahoo | world | `https://query1.finance.yahoo.com/v8/finance/chart/GC=F` | USD/oz | **Bắt buộc có User-Agent**, không thì 429 |
| vang.today | world + vn | `https://www.vang.today/api/prices` | USD/oz, VND/lượng | 1 API có cả 2 market |
| PNJ | vn | `https://edge-api.pnj.io/ecom-frontend/v1/get-gold-price?zone=00` | **nghìn đồng/chỉ** | Phải đổi đơn vị |
| ~~SJC~~ | | sjc.com.vn | | Cloudflare chặn |
| ~~DOJI, BTMC~~ | | | | API chết |

Nguồn free có thể chết bất cứ lúc nào, đó chính là lý do phải xoay nguồn.

<a id="buoc-0"></a>

## Bước 0. Setup project (làm một lần)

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

`packageManager` ghi version pnpm của bạn (`pnpm -v`). CI và Docker ở bước 8 dùng đúng version này. **Phải có trước khi chạy `pnpm add`**: pnpm 12 ghi field này vào `pnpm-lock.yaml`, thêm sau thì CI báo lockfile lệch.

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

**Mục tiêu:** `GET /health` → `200 { status: "ok" }`. Route không tồn tại → `404 { error: { code: "NOT_FOUND", ... } }`.

**Luồng chạy:**

```
request → helmet → cors → healthRouter ──(khớp)──→ trả JSON
                              └─(không khớp)→ notFoundHandler → NotFoundError → errorHandler → 404 JSON
```

### 1.1. `src/config/env.ts`: export `env`

- **Nhận:** `process.env` (mọi giá trị đều là chuỗi hoặc `undefined`).
- **Trả về:** object `env` đã đúng kiểu, ví dụ `{ NODE_ENV: "development", PORT: 3000, LOG_LEVEL: "debug", CORS_ORIGIN: "*" }`. `PORT` là **số**, không phải chuỗi.
- **Lỗi:** env sai (ví dụ `PORT=abc`) → in lỗi dễ đọc rồi thoát process với mã 1.
- **Làm thế nào:**
  1. Khai báo schema Zod (`z.object`) cho 4 biến, mỗi biến có `.default(...)`.
     - `NODE_ENV`, `LOG_LEVEL`: `z.enum`.
     - `PORT`: `z.coerce.number()` vì env luôn là chuỗi.
  2. `safeParse(process.env)`.
  3. Không thành công → `console.error` kèm `z.prettifyError(...)`, rồi `process.exit(1)`.
  4. Thành công → export `parsed.data`.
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
- **Làm thế nào:** gọi `next(...)` với một `NotFoundError`. Message chứa method và path, ví dụ `"Route GET /abc not found"`.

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
  1. `createApp().listen(env.PORT, ...)`, giữ lại biến `server`.
  2. Viết `shutdown(signal)`:
     - `server.close(cb)`: ngừng nhận request mới, chờ request đang chạy xong. Trong `cb` gọi `process.exit(0)`.
     - Đặt thêm một `setTimeout` 10 giây để ép `process.exit(1)` nếu đóng mãi không xong. Gọi `.unref()` để timer này không giữ process sống.
  3. `process.on("SIGTERM")` và `process.on("SIGINT")` gọi `shutdown`.

**Ý chính:**

- Tách `app.ts` (tạo app) khỏi `server.ts` (listen) → test gọi `createApp()` bằng supertest, không cần mở cổng.
- Express 5 tự chuyển lỗi trong handler `async` tới `errorHandler` → không cần `try/catch` hay `asyncHandler`.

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

Thêm biến `SOURCE_TIMEOUT_MS`: số nguyên dương, mặc định `5000`.

### 2.2. `src/lib/http.ts`: `fetchJson(url, timeoutMs, init?)`

- **Nhận:**
  - `url: string`
  - `timeoutMs: number`: quá thời gian này thì huỷ request.
  - `init?: RequestInit`: tuỳ chọn thêm cho `fetch`, chủ yếu là `headers`. Mặc định `{}`.
- **Trả về:** `Promise<unknown>`, là JSON đã parse nhưng **chưa kiểm tra kiểu**. Cố ý để `unknown` để người gọi buộc phải validate (bằng Zod) mới dùng được.
- **Ném lỗi khi:**
  - quá timeout
  - lỗi mạng
  - status không phải 2xx: message dạng `"HTTP 500 from <url>"`, test sẽ kiểm tra chuỗi `"HTTP 500"`
  - body không phải JSON
- **Làm thế nào:**
  1. Gọi `fetch` có sẵn của Node (không cần axios), truyền `init`.
  2. Thêm header `User-Agent` mặc định. Gộp với `init.headers` sao cho người gọi ghi đè được.
  3. Truyền `signal: AbortSignal.timeout(timeoutMs)` để tự huỷ khi quá giờ.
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
| constructor | base | `timeoutMs`, mặc định `env.SOURCE_TIMEOUT_MS` (test truyền `1000`) | | |
| `load()` (protected, abstract) | **lớp con** | không | `Promise<Quote[]>` chưa lọc | lỗi mạng, lỗi format |
| `fetch()` | base | không | `Promise<Quote[]>`, **chắc chắn có ít nhất 1 giá hợp lệ** | lỗi từ `load()`, hoặc `"no valid quotes"` |
| `getJson(url, schema, init?)` (protected) | base | URL, schema Zod, init | dữ liệu đã đúng kiểu của schema | lỗi từ `fetchJson`, `ZodError` |

**Làm thế nào:**

- **`fetch()`:**
  1. Gọi `load()`.
  2. Lọc bỏ quote không hợp lệ. Hợp lệ khi:
     - `buy` là số hữu hạn và > 0;
     - `sell` là `null` hoặc là số hữu hạn > 0.
  3. Không còn dòng nào → ném `Error("no valid quotes")`. Vậy "200 OK nhưng không có giá" cũng tính là lỗi.
  4. Còn thì trả về.
- **`getJson()`:**
  - Gọi `fetchJson` với `this.timeoutMs`, rồi `schema.parse(...)` kết quả.
  - Kiểu trả về là `z.infer<S>`, với `S extends z.ZodType`. Nhờ vậy lớp con nhận dữ liệu đã có kiểu.

**Vì sao:**

- **Validate dữ liệu nguồn:** dữ liệu từ ngoài không đáng tin. Nguồn đổi format thì ném lỗi ngay (để bước 3 chuyển nguồn khác), không trả rác cho web.
- **Interface vs class gốc:** `PriceService` chỉ biết interface `PriceSource`. `BaseSource` là khung tiện lợi cài sẵn interface đó (Template Method: `fetch` cố định các bước, chỉ `load` để lớp con viết). Không bắt buộc kế thừa: test dùng object giả `{ name, market, fetch }`.

### 2.5. `src/modules/prices/sources/gold-api.source.ts`: `GoldApiSource extends BaseSource`

- **API:** `GET https://api.gold-api.com/price/XAU`, trả về dạng `{ "price": 3591.55, "symbol": "XAU", ... }`.
- `name = "gold-api.com"`, `market = "world"`.
- **Schema:** chỉ khai báo field mình dùng: `price` là số.
- **`load()` trả về:** mảng 1 phần tử `{ code: "XAU_USD", name: "Vàng thế giới", buy: price, sell: null, unit: "USD/oz" }`.

### 2.6. `src/modules/prices/sources/index.ts`: `allSources()`

- **Nhận:** không.
- **Trả về:** `PriceSource[]`, mỗi lần gọi tạo instance mới. Hiện chỉ có `GoldApiSource`.
- Trong cùng một market, **đứng trước = ưu tiên thử trước** (bước 3 dùng). Thêm nguồn = thêm 1 dòng.

### 2.7. `src/modules/prices/prices.service.ts`: `class PriceService`

- **Constructor nhận:** `sources: PriceSource[]`.
- **`get(market)` trả về:** `Promise<Snapshot>`.
- **Làm thế nào (tạm thời, bước 3 sẽ đổi):**
  1. Tìm nguồn **đầu tiên** có `market` khớp. Không có → ném lỗi.
  2. Gọi `fetch()` của nguồn đó.
  3. Trả `{ market, source: <tên nguồn>, fetchedAt: <bây giờ>, quotes }`.

### 2.8. `src/modules/prices/prices.routes.ts`: `pricesRouter(service)`

- **Nhận:** `service: PriceService`, truyền từ ngoài vào chứ không tự tạo.
- **Trả về:** một Express `Router`.
- **Route `GET /prices/:market`:**
  1. `MarketSchema.parse(req.params.market)`. Giá trị lạ như `"mars"` → `ZodError` → `errorHandler` tự trả 422.
  2. `res.json(await service.get(market))`. Lỗi trong service cũng tự rơi về `errorHandler`.

### 2.9. `src/app.ts`: `createApp(deps?)`

- **Nhận:** `deps: AppDeps`, với `AppDeps = { priceService: PriceService }`. Không truyền thì mặc định tạo `PriceService` với `allSources()`.
- **Thêm:** gắn `pricesRouter(deps.priceService)` dưới prefix `/api`, sau `healthRouter`, trước `notFoundHandler`.
- **Vì sao truyền vào (DI):**
  - Chạy thật: không truyền gì, dùng nguồn thật.
  - Test: truyền service dùng nguồn giả, không gọi mạng.

**Cạm bẫy:**

- Test gọi API thật → chậm, lúc pass lúc fail. Giả `fetch` toàn cục bằng `vi.spyOn(globalThis, "fetch")`, cho nó trả về một `new Response(JSON.stringify(body), { status })`.
- Quên `vi.restoreAllMocks()` trong `afterEach` → mock của test này lọt sang test khác.

**Test:**

- `tests/helpers.ts`, 3 hàm dùng lại cho các bước sau:
  - `xau(price)`: tạo 1 `Quote` `XAU_USD`.
  - `fakeSource(name, result, market = "world")`: nguồn giả; `result` là `Quote[]` thì trả về, là `Error` thì ném. `fetch` là `vi.fn` để đếm số lần gọi.
  - `mockFetchJson(body, status = 200)`: giả `fetch` toàn cục.
- `base-source.test.ts`:
  - viết 1 lớp con test trả sẵn dữ liệu;
  - `[giá 0, NaN, 3500]` → chỉ còn 3500;
  - toàn giá rác → ném `"no valid quotes"`.
- `sources.test.ts`:
  - gold-api đúng format → đúng `Quote`;
  - HTTP 500 → ném `"HTTP 500"`;
  - thiếu `price` → ném.
- `prices.test.ts`:
  - `/api/prices/world` → 200, đúng `source`;
  - `/api/prices/mars` → 422.

<a id="p1-b3"></a>

## Bước 3. Xoay nguồn (fallback)

**Mục tiêu:** world có 3 nguồn. Nguồn 1 sập → tự dùng nguồn 2 → nguồn 3. Sập hết → `503 SOURCES_UNAVAILABLE`, kèm lý do từng nguồn.

**Luồng chạy:**

```
PriceService.get("world")
 → lọc nguồn market "world": [GoldApi, Yahoo, VangTodayWorld]
 → fetchFirstOk([...])
     GoldApi.fetch()  ✗ → ghi lại "gold-api.com: HTTP 500", thử tiếp
     Yahoo.fetch()    ✓ → trả { source: "yahoo", quotes }    (VangToday không bị gọi)
     (cả 3 đều ✗)     → ném AllSourcesFailedError([3 lý do]) → 503
```

### 3.1. `src/errors.ts`: thêm `AllSourcesFailedError extends AppError`

- **Nhận:** `details: string[]`, ví dụ `["gold-api.com: HTTP 500", "yahoo: The operation was aborted due to timeout"]`.
- **Làm thế nào:** gọi constructor cha với status `503`, message `"All price sources failed"`, code `"SOURCES_UNAVAILABLE"`, `details`.
- `errorHandler` đã xử lý mọi `AppError` → **không cần sửa** handler.

### 3.2. `src/modules/prices/sources/vang-today.source.ts`: `VangTodayWorldSource`

- **API:** `GET https://www.vang.today/api/prices`, trả về dạng:

```json
{ "success": true, "prices": { "XAUUSD": { "buy": 3590.25, "sell": 0 }, "SJL1L10": { "buy": 130000000, "sell": 135000000 }, "...": {} } }
```

- `name = "vang.today"`, `market = "world"`.
- **Schema:**
  - `success` phải đúng bằng `true` (`z.literal`).
  - `prices` là object có key động → dùng `z.record(<key>, <item>)`. Item gồm `buy`, `sell` là số.
- **`load()`:**
  - Lấy `prices.XAUUSD`.
  - Không có → trả `[]`. Base sẽ biến thành lỗi `"no valid quotes"`.
  - Có → 1 `Quote` `XAU_USD` với `sell: null`.
- Để URL và schema làm hằng ở đầu file, vì bước 4 dùng lại cho nguồn `vn`.

### 3.3. `src/modules/prices/sources/yahoo.source.ts`: `YahooSource`

- **API:** `GET https://query1.finance.yahoo.com/v8/finance/chart/GC=F`, trả về dạng `{ "chart": { "result": [ { "meta": { "regularMarketPrice": 3590.6 } } ] } }`.
- `name = "yahoo"`, `market = "world"`.
- **Schema:** `result` là mảng, có ít nhất 1 phần tử (`.min(1)`).
- **`load()`:**
  - Đọc `regularMarketPrice` của phần tử đầu → 1 `Quote` `XAU_USD`.
  - Do bật `noUncheckedIndexedAccess`, TS coi `result[0]` có thể `undefined` → dùng `?.` và mặc định `0`. Giá 0 sẽ bị base lọc thành lỗi.

### 3.4. `src/modules/prices/sources/index.ts`

Thêm 2 nguồn mới sau `GoldApiSource`. Thứ tự hiện tại là GoldApi → Yahoo → VangTodayWorld, và đó cũng là thứ tự ưu tiên.

### 3.5. `src/modules/prices/fallback.ts`: `fetchFirstOk(sources)`

- **Nhận:** `sources: PriceSource[]`, **đã lọc đúng market**, xếp theo ưu tiên.
- **Trả về:** `Promise<{ source: string; quotes: Quote[] }>`: tên và giá của **nguồn đầu tiên thành công**.
- **Ném lỗi:** `AllSourcesFailedError` khi không nguồn nào thành công, kể cả khi `sources` rỗng.
- **Làm thế nào:**
  1. Tạo mảng `errors` rỗng.
  2. Duyệt `for...of` từng nguồn. Bọc mỗi lần gọi `fetch()` trong `try/catch`:
     - Thành công và mảng không rỗng → `return` ngay. Không gọi các nguồn sau.
     - Mảng rỗng → coi như lỗi (phòng nguồn không kế thừa `BaseSource`).
     - Lỗi → tạo chuỗi `"<tên nguồn>: <message lỗi>"`, `logger.warn`, đẩy vào `errors`, thử nguồn kế.
  3. Hết vòng lặp → ném `AllSourcesFailedError(errors)`.
- **Vì sao tuần tự, không song song (`Promise.any`):** song song nhanh hơn khi nguồn 1 chậm, nhưng **mỗi lần gọi đốt lượt của mọi nguồn**. Từ bước 6 chỉ gọi ~1 lần/giờ nên tuần tự là đủ.

### 3.6. `src/modules/prices/prices.service.ts`: sửa `get()`

- Thay "tìm 1 nguồn" bằng "lọc **mọi** nguồn có market khớp" (`filter` thay vì `find`).
- Đưa danh sách đó vào `fetchFirstOk`.
- Lấy `source`, `quotes` trả về để bọc thành `Snapshot`.

**Cạm bẫy:**

- Yahoo trả 429 nếu thiếu header `User-Agent`. Header này đã đặt trong `fetchJson` ở bước 2.
- Nguồn trả 200 nhưng không có giá → `BaseSource` đã biến thành lỗi → fallback vẫn chuyển nguồn.

**Test (`fallback.test.ts`):**

- nguồn 1 OK → `source: "a"`, và `fetch` của nguồn 2 **không** được gọi;
- nguồn 1 ném lỗi → trả nguồn 2;
- nguồn 1 trả `[]` → trả nguồn 2;
- tất cả lỗi → `AllSourcesFailedError`, `statusCode` 503, `details` = `["a: x", "b: y"]`.

Thêm test route: tất cả nguồn sập → 503, `error.code = "SOURCES_UNAVAILABLE"`.

<a id="p1-b4"></a>

## Bước 4. Giá vàng VN

**Mục tiêu:** `GET /api/prices/vn` trả `SJC_BAR`, `RING_9999` theo **VND/lượng**. Nguồn: vang.today (ưu tiên), PNJ (dự phòng).

**Việc chính ở bước này là chuẩn hoá:** mỗi nguồn dùng mã và đơn vị riêng; ra khỏi source thì phải cùng một dạng `Quote`. Service, route và fallback **không sửa gì**.

| | Mã SJC | Mã nhẫn 9999 | Đơn vị gốc | Đổi về VND/lượng |
| --- | --- | --- | --- | --- |
| vang.today | `SJL1L10` | `SJ9999` | VND/lượng | giữ nguyên |
| PNJ | `SJC` | `N24K` | nghìn đồng/chỉ | × 1000 (ra đồng) × 10 (1 lượng = 10 chỉ) |
| **Mã chuẩn** | `SJC_BAR` | `RING_9999` | | |

### 4.1. `src/modules/prices/prices.types.ts`

Thêm `"vn"` vào `MarketSchema`. Từ đây `/api/prices/vn` không còn bị 422.

### 4.2. `src/modules/prices/sources/pnj.source.ts`: `PnjSource`

- **API:** `GET https://edge-api.pnj.io/ecom-frontend/v1/get-gold-price?zone=00`, trả về dạng:

```json
{ "data": [
  { "masp": "SJC",  "giamua": 13000, "giaban": 13500 },
  { "masp": "N24K", "giamua": 12700, "giaban": 13250 },
  { "masp": "9920", "giamua": 12487, "giaban": "Liên hệ" }
] }
```

- `name = "pnj"`, `market = "vn"`.
- **Schema:** `data` là mảng object có `masp` (chuỗi), `giamua`, `giaban`. Hai field giá để **`z.unknown()`**, không để `z.number()` (xem cạm bẫy).
- **Bảng `MAP`:** object có key là mã PNJ, value là `{ code, name }` chuẩn. Ví dụ `SJC` → `{ code: "SJC_BAR", name: "Vàng miếng SJC" }`.
- **Hàm phụ đổi đơn vị:**
  - **Nhận:** `unknown`.
  - **Trả về:** số VND/lượng.
  - **Làm thế nào:** parse bằng `z.number()` (không phải số thì ném lỗi) rồi nhân 10 000. Ví dụ `13500` → `135 000 000`.
- **`load()`:**
  1. Duyệt `data`.
  2. Dòng nào `masp` không có trong `MAP` → bỏ qua.
  3. Dòng có → đổi `giamua`, `giaban` qua hàm phụ, tạo `Quote` với `unit: "VND/luong"`.
  4. Trả mảng kết quả.

### 4.3. `src/modules/prices/sources/vang-today.source.ts`: thêm `VangTodayVnSource`

- Dùng lại URL và schema của bước 3 (cùng API).
- `name = "vang.today"`, `market = "vn"`.
- **Bảng `VN_MAP`:** `SJL1L10` → `SJC_BAR`, `SJ9999` → `RING_9999`.
- **`load()`:**
  - Duyệt **`VN_MAP`**, không duyệt `prices`.
  - Với mỗi key, lấy `prices[key]`. Có thì tạo `Quote` (giá giữ nguyên, `unit: "VND/luong"`).
  - Duyệt theo MAP thì thứ tự kết quả luôn cố định, và chỉ lấy đúng mã mình cần.

### 4.4. `src/modules/prices/sources/index.ts`

Thêm `VangTodayVnSource` rồi `PnjSource` (theo thứ tự ưu tiên). Service tự lọc theo `market` nên trộn chung 1 mảng với nguồn world không sao.

**Cạm bẫy (gặp thật):**

- PNJ có vài dòng `giaban` là **chuỗi** (`"Liên hệ"`). Nếu schema bắt mọi dòng là số thì **cả response bị từ chối**, dù 2 dòng mình cần vẫn đúng. → Chỉ parse số ở dòng có trong `MAP`. **Chỉ validate chặt phần mình dùng.**
- Giá lệch ×10 hoặc ×1000 là do quên đổi chỉ → lượng hoặc nghìn đồng → đồng.

**Test:**

- PNJ: response có dòng `"Liên hệ"` vẫn ra đúng 2 quote: SJC 130 000 000 / 135 000 000 và nhẫn.
- vang.today vn: đổi đúng mã, không lẫn `XAUUSD`.
- Route: có 1 nguồn `world` và 1 nguồn `vn` → `/api/prices/vn` trả `source` của nguồn `vn`.

<a id="p1-b5"></a>

## Bước 5. Cache 1 tiếng

**Mục tiêu:** trong 1 tiếng, nguồn chỉ bị gọi 1 lần dù có bao nhiêu request. Response có thêm field `stale`.

**Luồng chạy của `get(market)`:**

```
cache còn hạn?  ── có ──→ trả cache, stale: false
      │ không
      ▼
refresh(market)  ── đang có lời gọi khác chạy? ── có ──→ dùng chung Promise đó
      │                                           └ không → load(): fetchFirstOk → ghi cache
      ├─ thành công → trả giá mới, stale: false
      └─ lỗi ─→ có cache cũ?  ── có ──→ trả cache cũ, stale: true
                              └ không → ném lỗi (503)
```

| Kỹ thuật | Vấn đề | Cách làm |
| --- | --- | --- |
| **TTL cache** | Gọi nguồn mỗi request → chậm, bị nguồn chặn | `Map` market → `Snapshot`; `now - fetchedAt < ttl` thì trả cache |
| **Single-flight** | Cache vừa hết hạn, 100 request cùng lúc → 100 lần gọi nguồn (*cache stampede*) | `Map` market → `Promise` đang chạy; có rồi thì trả **cùng Promise đó**; xong thì xoá |
| **Stale-if-error** | Hết hạn đúng lúc mọi nguồn sập → web trắng trang | Có cache cũ thì trả nó kèm `stale: true`; không có mới ném 503 |

### 5.1. `src/config/env.ts`

Thêm `CACHE_TTL_MINUTES`: số dương, mặc định `60`.

### 5.2. `src/modules/prices/prices.service.ts`: viết lại `PriceService`

**Kiểu mới:**

- `PriceResult` = `Snapshot` + field `stale: boolean`.
- `Options`:
  - `ttlMs: number`: cache sống bao lâu.
  - `now?: () => number`: đồng hồ. Mặc định `Date.now`; test truyền đồng hồ giả.

**Constructor nhận:** `sources`, `opts: Options`. Lưu `now` = `opts.now` hoặc `Date.now`.

**State bên trong:**

- `cache`: `Map<Market, Snapshot>`, giá mới nhất của từng market.
- `inflight`: `Map<Market, Promise<Snapshot>>`, lời gọi nguồn **đang chạy** của từng market.

**`get(market)`** (route gọi hàm này)

- **Trả về:** `Promise<PriceResult>`.
- **Ném lỗi:** chỉ khi mọi nguồn sập **và** chưa từng có cache.
- **Làm thế nào:**
  1. Lấy cache của market. Có, và `now() - fetchedAt` nhỏ hơn `ttlMs` → trả cache với `stale: false`.
  2. Không thì gọi `refresh(market)` trong `try`. Thành công → trả kết quả với `stale: false`.
  3. `catch`:
     - không có cache cũ → ném lại lỗi;
     - có → log cảnh báo, trả cache cũ với `stale: true`.

**`refresh(market)`** (bỏ qua cache, luôn gọi nguồn; bước 6 dùng)

- **Trả về:** `Promise<Snapshot>`.
- **Làm thế nào (single-flight):**
  1. `inflight` đã có Promise cho market này → trả luôn Promise đó.
  2. Chưa có → gọi `load(market)`, gắn `.finally(...)` để xoá khỏi `inflight` khi xong (thành công hay lỗi đều xoá).
  3. Lưu Promise vào `inflight` rồi trả về.

**`load(market)`** (private)

- **Trả về:** `Promise<Snapshot>`.
- **Làm thế nào:**
  1. Lọc nguồn theo market, gọi `fetchFirstOk`.
  2. Tạo snapshot với `fetchedAt` lấy từ `this.now()`, **không** dùng `new Date()` trần.
  3. Ghi vào `cache`, rồi trả về.

### 5.3. `src/app.ts`

`PriceService` giờ cần `opts`. Default deps tạo service với `ttlMs = CACHE_TTL_MINUTES × 60 000`. Test nào tạo `PriceService` thì truyền thêm `{ ttlMs: ... }`.

**Cạm bẫy:**

- Quên xoá khỏi `inflight` trong `finally` → một lần lỗi làm kẹt vĩnh viễn: mọi request sau nhận lại đúng Promise đã reject đó.
- Dùng `Date.now()` trực tiếp → test phải chờ 1 tiếng thật. Mọi chỗ lấy giờ phải đi qua `this.now()`.
- Cache trong RAM mất khi restart và không dùng chung giữa nhiều instance. 1 instance là đủ; nhiều instance thì xem [Mở rộng](#mo-rong).

**Test (`cache.test.ts`):** dùng đồng hồ giả là object `{ t: 0 }`, `now` trả về `t`. Muốn thời gian trôi thì sửa `t`.

- gọi → đặt `t` = 1 giờ − 1ms → gọi lại → nguồn chỉ bị gọi **1** lần;
- đặt `t` = đúng 1 giờ → gọi **2** lần;
- 100 lần `get()` cùng lúc (nguồn giả chậm 10ms) → gọi **1** lần;
- có cache, rồi nguồn chuyển sang lỗi, `t` = 2 giờ → `stale: true`, giá cũ;
- chưa có cache + nguồn lỗi → ném `"All price sources failed"`;
- nguồn lỗi đúng 1 lần (`mockRejectedValueOnce`) → lần sau vẫn gọi được.

<a id="p1-b6"></a>

## Bước 6. Tự động cập nhật

**Mục tiêu:** server tự lấy giá lúc khởi động và mỗi giờ sau đó. Người dùng gần như luôn được trả từ cache, không phải chờ gọi nguồn.

### 6.1. `src/modules/prices/price-scheduler.ts`: `startPriceScheduler(service, intervalMs)`

- **Nhận:**
  - `service: Pick<PriceService, "refresh">`: chỉ cần object có hàm `refresh`, không cần cả class → test truyền `{ refresh: vi.fn() }` là đủ.
  - `intervalMs: number`: chu kỳ, đặt bằng TTL.
- **Trả về:** hàm `stop(): void` để dừng khi tắt server.
- **Ném lỗi:** không bao giờ. Lỗi của từng market tự bắt rồi log.
- **Làm thế nào:**
  1. Viết hàm `tick()`: duyệt mọi market trong `MarketSchema.options` (hiện là `["world", "vn"]`; thêm market là tự chạy). Với mỗi market:
     - gọi `service.refresh(market)`;
     - `.then` → log nguồn nào đã dùng;
     - `.catch` → log cảnh báo.
     - **Không `await`** → các market chạy song song.
  2. Gọi `tick()` ngay một lần.
  3. `setInterval(tick, intervalMs)`, rồi gọi `.unref()` trên timer.
  4. Trả về hàm `clearInterval(timer)`.
- **Vì sao:**
  - Thiếu `.catch` → `unhandledRejection`, Node có thể tắt process.
  - Gọi `refresh` chứ không gọi `get` vì muốn **luôn** lấy mới. Trùng lúc với request của người dùng thì single-flight (bước 5) gộp lại.
  - `unref()`: timer không giữ process sống → tắt server êm, test không treo.

### 6.2. `src/server.ts`

- **Tạo `PriceService` ở đây** (với `ttlMs`), rồi truyền **cùng một instance** cho cả `startPriceScheduler` và `createApp({ priceService })`.
- Giữ lại hàm `stop` của scheduler. Trong `shutdown`, gọi nó trước `server.close`.
- **Vì sao phải chung instance:** nếu `createApp()` tự tạo service riêng thì scheduler làm nóng một cache, còn route đọc một cache khác (lúc nào cũng trống).

**Cạm bẫy:**

- Không cần thư viện cron: chạy "mỗi N phút" thì `setInterval` là đủ. Chỉ dùng cron khi cần "lúc 8h sáng".
- Chạy nhiều instance → mỗi instance có scheduler riêng. 3–4 instance thì chấp nhận được.

**Test (`scheduler.test.ts`):** bật `vi.useFakeTimers()` trong `beforeEach`, tắt (`vi.useRealTimers()`) trong `afterEach`.

- vừa start → `refresh` được gọi với `"world"` rồi `"vn"`;
- tua 3 giờ (`vi.advanceTimersByTime`) → tổng 2 market × 4 lần = 8;
- `stop()` rồi tua 5 giờ → vẫn chỉ 2 lần;
- `refresh` luôn lỗi → tua 1 giờ (bản async: `advanceTimersByTimeAsync`) → vẫn gọi đủ 4 lần.

<a id="p1-b7"></a>

## Bước 7. Lịch sử giá (Postgres)

**Mục tiêu:** mỗi lần lấy giá mới từ nguồn thì ghi vào DB. `GET /api/prices/:market/history?days=7&code=SJC_BAR`. Cần DB đang chạy ([Bước 0.4](#buoc-0)).

**Luồng chạy:**

```
Ghi:  PriceService.load() → ghi cache → opts.onFresh(snapshot) (= saveSnapshot) → INSERT
Đọc:  GET /prices/vn/history?days=7 → validate query → listHistory("vn", 7) → SELECT → { market, days, items }
```

### 7.1. `migrations/001_price_history.sql`

Bảng `price_history`, mỗi dòng là 1 `Quote` tại 1 thời điểm:

| Cột | Kiểu | Ghi chú |
| --- | --- | --- |
| `id` | `BIGSERIAL PRIMARY KEY` | |
| `market`, `code`, `source`, `unit` | `TEXT NOT NULL` | |
| `buy` | `NUMERIC(16, 2) NOT NULL` | Tiền dùng `NUMERIC`, không dùng `float` |
| `sell` | `NUMERIC(16, 2)` | được `NULL` (giá thế giới) |
| `fetched_at` | `TIMESTAMPTZ NOT NULL` | |

Thêm index trên `(market, code, fetched_at)` vì query lịch sử luôn lọc đúng 3 cột này.

### 7.2. `src/config/env.ts`

Thêm `DATABASE_URL`: chuỗi không rỗng, **không có default**. Thiếu là không chạy.

### 7.3. `src/db/pool.ts`: export `pool`

- Một `pg.Pool` với:
  - `connectionString` lấy từ env;
  - tối đa 5 connection;
  - timeout kết nối 5s;
  - `statement_timeout` 10s.
- Lắng nghe event `"error"` của pool rồi log. Thiếu cái này thì một connection rảnh bị đứt sẽ làm crash process.

### 7.4. `src/db/migrate.ts`: `migrate()`

- **Nhận:** không. Đọc các file trong thư mục `migrations/`.
- **Trả về:** `Promise<void>`.
- **Ném lỗi:** file SQL nào lỗi thì rollback file đó rồi ném ra (server không khởi động).
- **Làm thế nào:**
  1. Lấy 1 client từ pool. Gọi `pg_advisory_lock(<số bất kỳ cố định>)` → 2 instance khởi động cùng lúc không chạy trùng migration.
  2. Tạo bảng `schema_migrations (name, applied_at)` nếu chưa có. Bảng này ghi file nào đã chạy.
  3. Đọc tên các file đã chạy vào một `Set`. Đọc danh sách file `.sql`, sắp theo tên.
  4. Mỗi file chưa chạy:
     - `BEGIN` → chạy nội dung file → ghi tên vào `schema_migrations` → `COMMIT`;
     - lỗi → `ROLLBACK`, ném tiếp.
  5. `finally`: `pg_advisory_unlock`, trả client về pool.

### 7.5. `src/modules/prices/history.repo.ts`

**`saveSnapshot(s: Snapshot): Promise<void>`**

- **Làm thế nào:** ghi mọi quote của snapshot trong **1 câu INSERT**, không lặp nhiều câu.
  - Truyền mỗi cột dưới dạng 1 mảng: mảng `code`, mảng `buy`, mảng `sell`, mảng `unit`.
  - Trong SQL dùng `unnest(...)` để ghép các mảng thành nhiều dòng.
  - `market`, `source`, `fetchedAt` giống nhau cho mọi dòng → truyền 1 giá trị.
  - Nhớ ép kiểu tham số (`::text[]`, `::numeric[]`, `::timestamptz`).

**`listHistory(market, days, code?)`**

- **Nhận:**
  - `market: Market`
  - `days: number`
  - `code?: string`: bỏ trống = mọi mã.
- **Trả về:** `Promise<HistoryRow[]>`, với `HistoryRow = { code, source, buy: number, sell: number | null, unit, fetchedAt: Date }`. Sắp **cũ → mới** để web vẽ biểu đồ được luôn.
- **Làm thế nào:**
  1. `WHERE`:
     - `market` khớp;
     - `fetched_at` trong `days` ngày gần đây (`now() - make_interval(days => ...)`);
     - lọc `code` chỉ khi có truyền: viết dạng "tham số là NULL **hoặc** code bằng tham số", truyền `null` khi không có.
  2. `ORDER BY fetched_at, code`.
  3. `buy`, `sell` ép sang `float8`: `pg` trả `NUMERIC` về dạng **chuỗi** (`"130000000.00"`), ép để web nhận số.
  4. Đặt alias cột `fetched_at` thành `"fetchedAt"` cho khớp JSON camelCase.

### 7.6. `src/modules/prices/prices.service.ts`: thêm hook `onFresh`

- `Options` thêm `onFresh?: (s: Snapshot) => Promise<void>`. Hàm này được gọi **mỗi khi lấy được giá mới từ nguồn**.
- **Làm thế nào:**
  1. Trong `load()`, sau khi ghi cache, gọi `onFresh` (nếu có) và `await`.
  2. Bọc lời gọi trong `try/catch`: lỗi thì log rồi bỏ qua, vẫn trả snapshot.
- **Vì sao:**
  - Service không biết DB là gì, chỉ báo "có giá mới đây". Sau này muốn bắn webhook hay gửi Telegram thì cũng cắm vào đây.
  - **Lưu lịch sử hỏng không được làm hỏng việc trả giá.**
  - Chỉ gọi khi lấy mới từ nguồn, không gọi khi trả từ cache → khoảng 1 dòng/mã/giờ.

### 7.7. `src/modules/prices/prices.routes.ts`: thêm route history

- **Schema query:**
  - `days`: dùng `z.coerce` (query luôn là chuỗi), số nguyên 1–365, mặc định 7.
  - `code`: chuỗi 1–32 ký tự, không bắt buộc.
- **Route `GET /prices/:market/history`:**
  1. Validate `market` như route cũ.
  2. Validate `req.query` bằng schema trên. `days=0` → `ZodError` → 422.
  3. Gọi `listHistory`.
  4. Trả `{ market, days, items }`.

### 7.8. `src/server.ts`

- Bọc toàn bộ vào `async function main()`, vì CommonJS không có `await` ở top-level.
- Thứ tự trong `main`:
  1. `await migrate()`.
  2. Tạo `PriceService` với `onFresh: saveSnapshot`.
  3. Start scheduler.
  4. Listen.
- `shutdown`: dừng scheduler. Trong callback của `server.close`: `await pool.end()` (bỏ qua lỗi) rồi `exit(0)`.
- `main()` lỗi → `logger.fatal` rồi `exit(1)`.

**Cạm bẫy:**

- Quên bọc `main()` → lỗi `TS1309 top-level await`.
- Test ghi DB thật → dùng DB riêng `gold_test`:
  - `TRUNCATE` trong `beforeEach`;
  - `pool.end()` trong `afterAll` (không thì test treo).

**Test:**

- `history.test.ts` (DB thật, `beforeAll` chạy `migrate`):
  - lưu 2 snapshot → đọc ra đúng số, cũ → mới;
  - `fetchedAt` giữ nguyên tới mili-giây;
  - `days=7` bỏ dòng 10 ngày trước;
  - `?code=RING_9999` chỉ ra nhẫn;
  - `/world/history` không lẫn dòng `vn`;
  - `days=0` → 422.
- `cache.test.ts`:
  - `get()` 2 lần → `onFresh` chỉ gọi 1 lần (lần 2 lấy từ cache);
  - `onFresh` reject → `get()` vẫn trả giá.

<a id="p1-b8"></a>

## Bước 8. CI/CD: GitHub Actions + deploy lên VPS

**Mục tiêu:**

- Mở PR → GitHub tự chạy `check`, `typecheck`, `test` (có Postgres), `build`. Đỏ thì không merge.
- Merge vào `main` → tự build image Docker → đẩy lên GHCR → SSH vào VPS → chạy bản mới → kiểm tra `/health`. Không cần SSH tay.
- Web gọi `https://<domain>/api/prices/vn`, có HTTPS tự động.

**Luồng chạy:**

```mermaid
flowchart LR
    PR["Mở PR"] --> CI["ci.yml: check, typecheck, test, build"]
    M["Push / merge vào main"] --> D1["deploy.yml: job ci (gọi lại ci.yml)"]
    D1 --> D2["job build: docker build, push ghcr.io/owner/repo:SHA"]
    D2 --> D3["job deploy: SSH vào VPS"]
    D3 --> V1["sửa IMAGE_TAG=SHA trong .env"]
    V1 --> V2["docker compose pull + up -d"]
    V2 --> V3{"/health OK trong 60s?"}
    V3 -->|có| OK["✓ xong"]
    V3 -->|không| FAIL["✗ in log app, job đỏ"]
```

Trên VPS:

```
Internet ──443──→ Caddy (HTTPS tự động) ──→ app:3000 ──→ db:5432 (Postgres, không mở ra ngoài)
                                              ↑
                         127.0.0.1:3000 (chỉ để workflow kiểm tra /health)
```

**Vì sao chọn cách này:**

- **Build image trên GitHub, VPS chỉ `pull`:** VPS không cần Node, pnpm, source code. VPS yếu cũng không bị build làm treo.
- **Tag image bằng commit SHA** (không chỉ `latest`): biết chính xác bản nào đang chạy, quay lại bản cũ chỉ cần đổi tag.
- **GHCR (GitHub Container Registry):** miễn phí, đăng nhập bằng `GITHUB_TOKEN` có sẵn trong workflow, không phải tạo token riêng.
- **Migration chạy lúc app khởi động** (bước 7 đã làm, có advisory lock) → deploy không cần bước migrate riêng.

### 8.1. `Dockerfile`: build nhiều tầng (multi-stage)

| Tầng | Làm gì | Vì sao |
| --- | --- | --- |
| `build` | Cài **mọi** dependency, `pnpm build` ra `dist/` | Build cần `typescript`, `tsc-alias` (devDependencies) |
| `prod-deps` | `pnpm install --prod` | Chỉ lấy gói cần lúc chạy |
| cuối | Chỉ copy `node_modules` (prod) + `dist/` + `migrations/` + `package.json` | Image nhỏ, không có source TS, không có công cụ build |

Cần nhớ:

- Copy `package.json`, `pnpm-lock.yaml`, **`pnpm-workspace.yaml`** trước, `pnpm install`, rồi mới copy `src`. Sửa code mà không đổi dependency thì Docker dùng lại cache tầng install → build nhanh.
- `pnpm install --frozen-lockfile`: lockfile lệch với `package.json` thì **báo lỗi** thay vì tự cài bản khác.
- `ENV NODE_ENV=production`: logger không dùng `pino-pretty` (gói này không có trong image).
- **Phải `COPY migrations`**: `migrate()` đọc `process.cwd()/migrations`, và `WORKDIR /app` nên đường dẫn là `/app/migrations`.
- `USER node`: không chạy bằng root.
- `HEALTHCHECK` gọi `/health` bằng `wget` (image alpine có sẵn, không có `curl`).
- `CMD ["node", ..., "dist/server.js"]`, **không** dùng `pnpm start`: chạy `node` trực tiếp thì `SIGTERM` của `docker stop` tới thẳng app → `shutdown()` ở bước 1 chạy, tắt êm.

### 8.2. `.dockerignore`

Bỏ `node_modules`, `dist`, `tests`, `.env`, `.git`, `.github`, log. Nhất là **`.env`**: không để mật khẩu lọt vào image.

### 8.3. `docker-compose.prod.yml`: file chạy trên VPS

Khác `docker-compose.yml` (chỉ có DB cho dev) ở chỗ có đủ 3 service:

| Service | Ghi chú |
| --- | --- |
| `app` | `image: ${IMAGE}:${IMAGE_TAG}` lấy từ `.env` trên VPS. `DATABASE_URL` trỏ tới host `db` (tên service), không phải `localhost`. Port chỉ mở `127.0.0.1:3000` |
| `db` | Postgres 17, có volume. **Không** khai báo `ports` → Internet không chạm được DB. `depends_on: condition: service_healthy` để app chờ DB sẵn sàng mới chạy migration |
| `caddy` | Mở cổng 80, 443. Tự xin chứng chỉ Let's Encrypt cho `DOMAIN`, chuyển request vào `app:3000` |

`docker compose` tự đọc file `.env` cùng thư mục để thay `${...}` trong file compose. `env_file: .env` thì đưa các biến đó vào container. Một file `.env` dùng cho cả hai.

### 8.4. `Caddyfile`

3 dòng: domain lấy từ biến `DOMAIN`, nén gzip, `reverse_proxy app:3000`.

### 8.5. `.github/workflows/ci.yml`

- **Chạy khi:** `pull_request`, và khi được workflow khác gọi (`workflow_call`).
- **Postgres cho test:** khai báo `services.postgres` với `POSTGRES_DB: gold_test`, map cổng `5433:5432`, đúng với `DATABASE_URL` trong `vitest.config.mts`. Không phải sửa config test.
- **Các bước:** checkout → `pnpm/action-setup` (đọc version từ `packageManager`) → `setup-node` 22 có cache pnpm → `pnpm install --frozen-lockfile` → `check` → `typecheck` → `test` → `build`.

### 8.6. `.github/workflows/deploy.yml`

- **Chạy khi:** push vào `main`, hoặc bấm tay (`workflow_dispatch`).
- **`concurrency`:** 2 lần push liền nhau thì deploy lần lượt, không chạy chồng.
- **3 job nối nhau bằng `needs`:**
  1. `ci`: `uses: ./.github/workflows/ci.yml`. Test đỏ thì dừng, không build.
  2. `build`: login GHCR bằng `GITHUB_TOKEN` (cần `permissions: packages: write`), `docker/build-push-action` đẩy 2 tag `:<sha>` và `:latest`. Có cache `type=gha` → lần sau build nhanh.
  3. `deploy` (`environment: production`):
     1. Ghi private key và `known_hosts` từ secrets ra `~/.ssh`.
     2. `scp` `docker-compose.prod.yml` + `Caddyfile` lên VPS. File cấu hình nằm trong git, VPS luôn có bản mới nhất.
     3. `docker login ghcr.io` trên VPS, token truyền qua **stdin** (không lộ trong lệnh). `GITHUB_TOKEN` hết hạn khi job xong nên không phải giữ token lâu dài trên VPS.
     4. Trên VPS: `sed` sửa `IMAGE`, `IMAGE_TAG` trong `.env` → `compose pull app` → `logout` → `compose up -d`.
     5. Gọi `curl 127.0.0.1:3000/health` tối đa 30 lần × 2s. Lên → dọn image cũ, xong. Không lên → in 100 dòng log của app, job đỏ.

### 8.7. Chuẩn bị VPS (làm một lần, bằng tay)

Ví dụ VPS Ubuntu 24.04, domain `gold-api.example.com`.

**1. Trỏ DNS:** tạo bản ghi `A` `gold-api.example.com` → IP VPS. Kiểm tra: `dig +short gold-api.example.com`.

**2. Cài Docker + tạo user `deploy`** (SSH vào VPS bằng root hoặc user có sudo):

```bash
curl -fsSL https://get.docker.com | sh
adduser --disabled-password --gecos "" deploy
usermod -aG docker deploy           # deploy chạy được docker không cần sudo
mkdir -p /opt/gold-price && chown deploy:deploy /opt/gold-price

ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw --force enable
```

> User trong group `docker` gần như có quyền root. Chỉ dùng user này cho deploy, key của nó chỉ để trong GitHub secrets.

**3. Tạo SSH key cho GitHub Actions** (chạy trên **máy bạn**, không phải VPS):

```bash
ssh-keygen -t ed25519 -f ~/.ssh/gold-deploy -C "github-actions-gold-price" -N ""
ssh-copy-id -i ~/.ssh/gold-deploy.pub deploy@<IP_VPS>
ssh -i ~/.ssh/gold-deploy deploy@<IP_VPS> docker ps    # phải chạy được, không hỏi mật khẩu
ssh-keyscan -H <IP_VPS>                                  # copy output, dùng cho VPS_KNOWN_HOSTS
```

**4. Tạo `/opt/gold-price/.env` trên VPS** (đăng nhập bằng user `deploy`). File này **không** nằm trong git:

```bash
# /opt/gold-price/.env
DOMAIN=gold-api.example.com
IMAGE=ghcr.io/<owner>/<repo>      # chữ thường; workflow tự ghi lại mỗi lần deploy
IMAGE_TAG=latest                  # workflow tự ghi SHA mỗi lần deploy

PORT=3000
LOG_LEVEL=info
CORS_ORIGIN=https://web-cua-ban.com
SOURCE_TIMEOUT_MS=5000
CACHE_TTL_MINUTES=60

POSTGRES_USER=app
POSTGRES_PASSWORD=<chuỗi ngẫu nhiên: openssl rand -hex 24>
POSTGRES_DB=gold
```

```bash
chmod 600 /opt/gold-price/.env
```

- **Không** ghi `DATABASE_URL` và `NODE_ENV` ở đây: `docker-compose.prod.yml` tự ghép `DATABASE_URL` từ `POSTGRES_*` và đặt `NODE_ENV=production`.
- `CORS_ORIGIN` đặt đúng domain web, đừng để `*` ở prod.
- Mật khẩu chỉ dùng chữ và số (ví dụ `openssl rand -hex`). Ký tự như `@`, `/`, `:` làm hỏng `DATABASE_URL`.

**5. Thêm secrets trên GitHub:** repo → Settings → Secrets and variables → Actions → New repository secret:

| Secret | Giá trị |
| --- | --- |
| `VPS_HOST` | IP hoặc hostname VPS |
| `VPS_USER` | `deploy` |
| `VPS_SSH_KEY` | Nội dung file `~/.ssh/gold-deploy` (**private** key, cả dòng `BEGIN`/`END`) |
| `VPS_KNOWN_HOSTS` | Output của `ssh-keyscan -H <IP_VPS>` |

`GITHUB_TOKEN` có sẵn, không cần tạo. Muốn bắt phải bấm duyệt trước khi deploy: Settings → Environments → `production` → Required reviewers.

**6. Lần deploy đầu:** push vào `main` (hoặc tab Actions → Deploy → Run workflow). Xong thì:

```bash
curl https://gold-api.example.com/health
curl https://gold-api.example.com/api/prices/vn
```

### 8.8. Vận hành hằng ngày

| Việc | Lệnh (trên VPS, trong `/opt/gold-price`) |
| --- | --- |
| Xem log | `docker compose -f docker-compose.prod.yml logs -f app` |
| Đang chạy bản nào | `grep IMAGE_TAG .env` → so với commit SHA trên GitHub |
| **Quay lại bản cũ** | Cách 1: GitHub → Actions → mở lần deploy cũ đã xanh → Re-run job `deploy`. Cách 2 (tay): sửa `IMAGE_TAG=<sha cũ>` trong `.env` → `docker compose -f docker-compose.prod.yml up -d` |
| Đổi biến môi trường | Sửa `.env` → `docker compose -f docker-compose.prod.yml up -d` (compose tự tạo lại container) |
| Backup DB | `docker compose -f docker-compose.prod.yml exec -T db pg_dump -U app gold \| gzip > backup-$(date +%F).sql.gz` |
| Vào psql | `docker compose -f docker-compose.prod.yml exec db psql -U app gold` |

Backup tự động mỗi ngày: thêm dòng trên vào `crontab -e` của user `deploy` (nhớ `cd /opt/gold-price &&` ở đầu, và `%` trong crontab phải viết `\%`).

**Cạm bẫy:**

- **Quên `packageManager` hoặc quên commit `pnpm-lock.yaml`** → CI báo lockfile lệch. Đổi dependency thì luôn commit cả lockfile.
- **Tên image có chữ hoa** (`ghcr.io/MyOrg/...`) → GHCR từ chối. Workflow dùng `${GITHUB_REPOSITORY,,}` (bash: đổi sang chữ thường).
- **VPS đã có Nginx** (ví dụ đang chạy `mini-app-server`) → cổng 80/443 bị chiếm, Caddy không chạy được. Khi đó xoá service `caddy` khỏi compose, thêm vào Nginx:

  ```nginx
  server {
    server_name gold-api.example.com;
    location / {
      proxy_pass http://127.0.0.1:3000;
      proxy_set_header Host $host;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
      proxy_set_header X-Forwarded-Proto $scheme;
    }
  }
  ```

  rồi `certbot --nginx -d gold-api.example.com` để có HTTPS.
- **Mở port DB ra ngoài** (`ports: "5432:5432"` trong compose prod) → bot quét mật khẩu Postgres liên tục. DB chỉ cần app gọi qua mạng nội bộ của compose.
- **Deploy có vài giây gián đoạn** lúc `up -d` thay container cũ bằng container mới. Với API giá vàng là chấp nhận được. Cần không gián đoạn thì phải chạy 2 bản app sau proxy (xem [Mở rộng](#mo-rong)).
- **Scheduler chạy theo từng container**: chỉ chạy **1** replica app. Scale nhiều replica thì nguồn bị gọi nhiều lần hơn (xem bước 6).
- Đặt `VPS_SSH_KEY` là **public** key (`.pub`) → `Permission denied (publickey)`. Secret phải là private key; public key nằm trong `~/.ssh/authorized_keys` trên VPS.

**Kiểm tra trước khi push (chạy ở máy):**

```bash
docker build -t gold-price:local .                       # build được image
pnpm check && pnpm typecheck && pnpm test && pnpm build  # giống CI
```

---

<a id="them-nguon"></a>

# ★ CÁCH THÊM NGUỒN MỚI

Ví dụ thêm nguồn DOJI cho market `vn`. **Không phải sửa service, route, cache hay fallback.**

**1. Tạo `src/modules/prices/sources/doji.source.ts`:**

```ts
import { z } from "zod";
import type { Quote } from "../prices.types";
import { BaseSource } from "./base-source";

// Chỉ khai báo những field mình dùng.
const Body = z.object({ items: z.array(z.object({ code: z.string(), buy: z.number(), sell: z.number() })) });

export class DojiSource extends BaseSource {
  readonly name = "doji";
  readonly market = "vn";

  protected async load(): Promise<Quote[]> {
    const { items } = await this.getJson("https://api.doji.example/prices", Body);
    const sjc = items.find((i) => i.code === "SJC");
    if (!sjc) return []; // rỗng -> base ném lỗi -> tự chuyển nguồn khác
    return [{ code: "SJC_BAR", name: "Vàng miếng SJC", buy: sjc.buy, sell: sjc.sell, unit: "VND/luong" }];
  }
}
```

**2. Thêm 1 dòng vào `sources/index.ts`** (vị trí = độ ưu tiên):

```ts
    // vn
    new VangTodayVnSource(),
    new DojiSource(),   // <- mới, ưu tiên thứ 2
    new PnjSource(),
```

**3. Viết test** trong `tests/sources.test.ts`: `mockFetchJson(<response mẫu>)` → kỳ vọng `Quote[]` đúng mã và đơn vị.

Checklist cho source mới:
- [ ] Đơn vị ra đúng `VND/luong` hoặc `USD/oz` (kiểm tra bằng một số thật).
- [ ] Mã ra là mã chuẩn (`SJC_BAR`, `RING_9999`, `XAU_USD`). Mã mới thì thống nhất tên trước.
- [ ] Schema Zod chỉ bắt chặt các field mình dùng.
- [ ] Cần header (API key, User-Agent) thì truyền qua `getJson(url, schema, { headers })`. Key để trong env, không hard-code.
- [ ] Đã gọi thử API thật 1 lần.

Thêm **market mới** (ví dụ `silver`): thêm vào `MarketSchema`, viết source có `market = "silver"`. Scheduler tự chạy cho market mới vì nó lặp qua `MarketSchema.options`.

---

<a id="mo-rong"></a>

# MỞ RỘNG SAU (CHƯA LÀM)

| Ý tưởng | Khi nào cần | Gợi ý |
| --- | --- | --- |
| Tạm bỏ qua nguồn vừa sập (circuit breaker) | Nguồn chết lâu, lần nào cũng phải chờ timeout | Lưu `failedUntil` theo từng nguồn, bỏ qua nó trong 10 phút |
| Bật/tắt nguồn bằng env | Muốn tắt nguồn mà không deploy lại | `DISABLED_SOURCES=pnj,yahoo`, lọc trong `allSources()` |
| Redis thay cache RAM | Chạy nhiều instance | Giữ nguyên interface của `PriceService` |
| Nạp cache từ DB khi khởi động | Restart xong mà mọi nguồn đang sập | Đọc snapshot mới nhất trong `price_history` |
| `GET /api/sources` | Muốn xem nguồn nào đang sống | Trả lần thành công/lỗi gần nhất của từng nguồn |
| Header `Cache-Control` | Giảm tải cho server | `max-age=60` trên route giá |
| Deploy không gián đoạn | Không chấp nhận vài giây lỗi lúc deploy | 2 container app sau Caddy (`reverse_proxy app1:3000 app2:3000`), thay lần lượt; scheduler chỉ bật ở 1 container (thêm env `SCHEDULER_ENABLED`) |
| Theo dõi uptime | Muốn biết khi API chết | UptimeRobot / Better Stack gọi `https://<domain>/health` mỗi 5 phút |

# PHỤ LỤC: LỖI HAY GẶP

| Triệu chứng | Nguyên nhân | Sửa |
| --- | --- | --- |
| Yahoo trả 429 | Thiếu `User-Agent` | Đặt header trong `fetchJson` |
| PNJ luôn lỗi ZodError | Schema bắt mọi dòng là `number` | Chỉ parse dòng có trong `MAP` |
| Giá VN lệch ×10 hoặc ×1000 | Quên đổi chỉ → lượng hoặc nghìn đồng → đồng | `× 10_000` cho PNJ |
| `buy` trả về là chuỗi `"130000000.00"` | `pg` trả `NUMERIC` dạng chuỗi | `buy::float8 AS buy` |
| `ECONNREFUSED :5433` | Chưa bật DB | `docker compose up -d db` |
| Test treo không thoát | Timer/pool chưa đóng | `timer.unref()`, `afterAll(() => pool.end())` |
| `TS1309 top-level await` | `server.ts` là CommonJS | Bọc vào `async function main()` |
| `tsx: not found` / `vitest: not found` | Chưa chạy lệnh cài ở [0.3](#buoc-0) | Chạy lại đúng lệnh đó |
| `ERR_PNPM_IGNORED_BUILDS ... esbuild` | Thiếu `pnpm-workspace.yaml` (`allowBuilds`) | Tạo file theo 0.2 rồi `pnpm install` |
| CI: `lockfile is not up to date` / `packageManagerDependencies` | Sửa `package.json` (thêm gói, thêm `packageManager`) mà chưa cài lại | `pnpm install` ở máy rồi commit cả `pnpm-lock.yaml` |
| Prod: `unable to determine transport target for "pino-pretty"` | Prod chạy với `NODE_ENV=development` | Đặt `NODE_ENV=production` (Dockerfile ở bước 8 đã đặt) |
| Deploy: `ENOENT: no such file or directory, scandir '/app/migrations'` | Image thiếu thư mục `migrations/` | `COPY migrations ./migrations` trong Dockerfile |
| Deploy: `denied` khi pull `ghcr.io/...` | VPS chưa login GHCR hoặc tên image có chữ hoa | Xem [bước 8](#p1-b8) |
| Caddy không lấy được HTTPS | DNS chưa trỏ về VPS, hoặc cổng 80/443 bị chặn / đã có Nginx chiếm | `dig +short <domain>`, `ufw allow 80,443/tcp`, xem cạm bẫy bước 8 |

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

<a id="p2-b4"></a>

## Bước 4. Giá vàng VN

Thứ tự viết: `src/modules/prices/prices.types.ts` → `src/modules/prices/sources/pnj.source.ts` → `src/modules/prices/sources/vang-today.source.ts` → `src/modules/prices/sources/index.ts`

**`src/modules/prices/prices.types.ts`**

```ts
import { z } from "zod";

export const MarketSchema = z.enum(["world", "vn"]);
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

**`src/modules/prices/sources/pnj.source.ts`**

```ts
import { z } from "zod";
import type { Quote } from "../prices.types";
import { BaseSource } from "./base-source";

// Chỉ ép kiểu chặt các dòng mình dùng: PNJ có vài dòng khác trả giá dạng chuỗi.
const Body = z.object({
  data: z.array(z.object({ masp: z.string(), giamua: z.unknown(), giaban: z.unknown() })),
});
const Price = z.number();

// PNJ trả "nghìn đồng / chỉ". 1 lượng = 10 chỉ  =>  VND/lượng = giá * 1000 * 10.
const toVndPerLuong = (v: unknown) => Price.parse(v) * 10_000;

// Mã của PNJ -> mã chuẩn của mình.
const MAP: Record<string, { code: string; name: string }> = {
  SJC: { code: "SJC_BAR", name: "Vàng miếng SJC" },
  N24K: { code: "RING_9999", name: "Nhẫn trơn 9999" },
};

export class PnjSource extends BaseSource {
  readonly name = "pnj";
  readonly market = "vn";

  protected async load(): Promise<Quote[]> {
    const url = "https://edge-api.pnj.io/ecom-frontend/v1/get-gold-price?zone=00";
    const { data } = await this.getJson(url, Body);
    const quotes: Quote[] = [];
    for (const item of data) {
      const m = MAP[item.masp];
      if (!m) continue;
      const buy = toVndPerLuong(item.giamua);
      const sell = toVndPerLuong(item.giaban);
      quotes.push({ ...m, buy, sell, unit: "VND/luong" });
    }
    return quotes;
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

// vang.today trả sẵn VND/lượng, chỉ cần đổi mã.
const VN_MAP: Record<string, { code: string; name: string }> = {
  SJL1L10: { code: "SJC_BAR", name: "Vàng miếng SJC" },
  SJ9999: { code: "RING_9999", name: "Nhẫn trơn 9999" },
};

export class VangTodayVnSource extends BaseSource {
  readonly name = "vang.today";
  readonly market = "vn";

  protected async load(): Promise<Quote[]> {
    const { prices } = await this.getJson(URL, Body);
    const quotes: Quote[] = [];
    for (const [key, m] of Object.entries(VN_MAP)) {
      const item = prices[key];
      if (item) quotes.push({ ...m, buy: item.buy, sell: item.sell, unit: "VND/luong" });
    }
    return quotes;
  }
}
```

**`src/modules/prices/sources/index.ts`**

```ts
import type { PriceSource } from "../prices.types";
import { GoldApiSource } from "./gold-api.source";
import { PnjSource } from "./pnj.source";
import { VangTodayVnSource, VangTodayWorldSource } from "./vang-today.source";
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
    // vn
    new VangTodayVnSource(),
    new PnjSource(),
  ];
}
```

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

describe("market vn", () => {
  it("chỉ dùng nguồn của market vn", async () => {
    const res = await request(appWith(["w", [xau(1)], "world"], ["v", [xau(2)], "vn"])).get(
      "/api/prices/vn",
    );
    expect(res.body).toMatchObject({ market: "vn", source: "v" });
  });
});
```

</details>

<details><summary><code>tests/sources.test.ts</code></summary>

```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { GoldApiSource } from "@/modules/prices/sources/gold-api.source";
import { PnjSource } from "@/modules/prices/sources/pnj.source";
import {
  VangTodayVnSource,
  VangTodayWorldSource,
} from "@/modules/prices/sources/vang-today.source";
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

describe("pnj", () => {
  it("đổi nghìn đồng/chỉ -> VND/lượng, bỏ qua dòng không dùng (kể cả giá dạng chuỗi)", async () => {
    mockFetchJson({
      data: [
        { masp: "SJC", giamua: 13000, giaban: 13500 },
        { masp: "N24K", giamua: 12700, giaban: 13250 },
        { masp: "9920", giamua: 12487, giaban: "Liên hệ" },
      ],
    });
    expect(await new PnjSource(1000).fetch()).toEqual([
      {
        code: "SJC_BAR",
        name: "Vàng miếng SJC",
        buy: 130_000_000,
        sell: 135_000_000,
        unit: "VND/luong",
      },
      {
        code: "RING_9999",
        name: "Nhẫn trơn 9999",
        buy: 127_000_000,
        sell: 132_500_000,
        unit: "VND/luong",
      },
    ]);
  });
});

describe("vang.today (vn)", () => {
  it("đổi mã SJL1L10/SJ9999 sang mã chuẩn", async () => {
    mockFetchJson({
      success: true,
      prices: {
        SJL1L10: { buy: 130_000_000, sell: 135_000_000 },
        SJ9999: { buy: 128_800_000, sell: 134_800_000 },
        XAUUSD: { buy: 3590, sell: 0 },
      },
    });
    expect(await new VangTodayVnSource(1000).fetch()).toMatchObject([
      { code: "SJC_BAR", buy: 130_000_000 },
      { code: "RING_9999", sell: 134_800_000 },
    ]);
  });
});
```

</details>

<a id="p2-b5"></a>

## Bước 5. Cache 1 tiếng

Thứ tự viết: `.env.example` → `src/config/env.ts` → `src/modules/prices/prices.service.ts` → `src/app.ts`

**`.env.example`**

```bash
NODE_ENV=development
PORT=3000
LOG_LEVEL=debug
CORS_ORIGIN=*
SOURCE_TIMEOUT_MS=5000
CACHE_TTL_MINUTES=60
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
  CACHE_TTL_MINUTES: z.coerce.number().positive().default(60),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment variables:", z.prettifyError(parsed.error));
  process.exit(1);
}

export const env = parsed.data;
```

**`src/modules/prices/prices.service.ts`**

```ts
import { logger } from "@/config/logger";
import { fetchFirstOk } from "./fallback";
import type { Market, PriceSource, Snapshot } from "./prices.types";

export interface PriceResult extends Snapshot {
  stale: boolean; // true = mọi nguồn đang sập, đây là giá cũ trong cache
}

interface Options {
  ttlMs: number;
  now?: () => number; // test truyền đồng hồ giả
}

export class PriceService {
  private readonly cache = new Map<Market, Snapshot>();
  private readonly inflight = new Map<Market, Promise<Snapshot>>();
  private readonly now: () => number;

  constructor(
    private readonly sources: PriceSource[],
    private readonly opts: Options,
  ) {
    this.now = opts.now ?? Date.now;
  }

  /** Còn hạn thì trả cache. Hết hạn thì gọi nguồn; nguồn sập hết thì trả giá cũ (stale). */
  async get(market: Market): Promise<PriceResult> {
    const cached = this.cache.get(market);
    if (cached && this.now() - cached.fetchedAt.getTime() < this.opts.ttlMs) {
      return { ...cached, stale: false };
    }
    try {
      return { ...(await this.refresh(market)), stale: false };
    } catch (err) {
      if (!cached) throw err;
      logger.warn({ market }, "All sources down, serving stale cache");
      return { ...cached, stale: true };
    }
  }

  /** Gọi nguồn ngay, bỏ qua cache. Nhiều lời gọi cùng lúc cho 1 market chỉ gọi nguồn 1 lần. */
  refresh(market: Market): Promise<Snapshot> {
    const running = this.inflight.get(market);
    if (running) return running;
    const p = this.load(market).finally(() => this.inflight.delete(market));
    this.inflight.set(market, p);
    return p;
  }

  private async load(market: Market): Promise<Snapshot> {
    const candidates = this.sources.filter((s) => s.market === market);
    const { source, quotes } = await fetchFirstOk(candidates);
    const snapshot: Snapshot = { market, source, fetchedAt: new Date(this.now()), quotes };
    this.cache.set(market, snapshot);
    return snapshot;
  }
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

const defaultDeps = (): AppDeps => ({
  priceService: new PriceService(allSources(), { ttlMs: env.CACHE_TTL_MINUTES * 60_000 }),
});

export function createApp(deps: AppDeps = defaultDeps()) {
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

<details><summary><code>tests/cache.test.ts</code></summary>

```ts
import { describe, expect, it, vi } from "vitest";
import { PriceService } from "@/modules/prices/prices.service";
import type { PriceSource } from "@/modules/prices/prices.types";
import { fakeSource, xau } from "./helpers";

const HOUR = 3_600_000;

/** Service với đồng hồ giả: tăng `clock.t` để giả thời gian trôi. */
function setup(source: PriceSource) {
  const clock = { t: 0 };
  const service = new PriceService([source], { ttlMs: HOUR, now: () => clock.t });
  return { service, clock };
}

describe("cache", () => {
  it("trong 1 tiếng: gọi 2 lần, nguồn chỉ bị gọi 1 lần", async () => {
    const src = fakeSource("a", [xau(1)]);
    const { service, clock } = setup(src);
    await service.get("world");
    clock.t = HOUR - 1;
    await service.get("world");
    expect(src.fetch).toHaveBeenCalledTimes(1);
  });

  it("quá 1 tiếng: gọi lại nguồn", async () => {
    const src = fakeSource("a", [xau(1)]);
    const { service, clock } = setup(src);
    await service.get("world");
    clock.t = HOUR;
    await service.get("world");
    expect(src.fetch).toHaveBeenCalledTimes(2);
  });

  it("100 request cùng lúc khi cache trống: nguồn chỉ bị gọi 1 lần", async () => {
    const src = fakeSource("a", [xau(1)]);
    vi.mocked(src.fetch).mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve([xau(1)]), 10)),
    );
    const { service } = setup(src);
    await Promise.all(Array.from({ length: 100 }, () => service.get("world")));
    expect(src.fetch).toHaveBeenCalledTimes(1);
  });

  it("hết hạn + mọi nguồn sập: trả giá cũ, stale = true", async () => {
    const src = fakeSource("a", [xau(1)]);
    const { service, clock } = setup(src);
    await service.get("world");
    vi.mocked(src.fetch).mockRejectedValue(new Error("down"));
    clock.t = 2 * HOUR;
    expect(await service.get("world")).toMatchObject({ stale: true, quotes: [{ buy: 1 }] });
  });

  it("chưa có cache + mọi nguồn sập: ném lỗi", async () => {
    const { service } = setup(fakeSource("a", new Error("down")));
    await expect(service.get("world")).rejects.toThrow("All price sources failed");
  });

  it("lỗi 1 lần không làm kẹt: lần sau gọi lại được", async () => {
    const src = fakeSource("a", [xau(1)]);
    vi.mocked(src.fetch).mockRejectedValueOnce(new Error("down"));
    const { service } = setup(src);
    await expect(service.get("world")).rejects.toThrow();
    expect(await service.get("world")).toMatchObject({ stale: false });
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
  createApp({
    priceService: new PriceService(
      sources.map((s) => fakeSource(...s)),
      { ttlMs: 60_000 },
    ),
  });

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

describe("market vn", () => {
  it("chỉ dùng nguồn của market vn", async () => {
    const res = await request(appWith(["w", [xau(1)], "world"], ["v", [xau(2)], "vn"])).get(
      "/api/prices/vn",
    );
    expect(res.body).toMatchObject({ market: "vn", source: "v" });
  });
});
```

</details>

<a id="p2-b6"></a>

## Bước 6. Tự động cập nhật

Thứ tự viết: `src/modules/prices/price-scheduler.ts` → `src/server.ts`

**`src/modules/prices/price-scheduler.ts`**

```ts
import { logger } from "@/config/logger";
import type { PriceService } from "./prices.service";
import { MarketSchema } from "./prices.types";

/**
 * Cập nhật giá mọi market ngay khi gọi, rồi lặp lại mỗi `intervalMs`.
 * Trả về hàm `stop()` để dừng khi tắt server.
 */
export function startPriceScheduler(
  service: Pick<PriceService, "refresh">,
  intervalMs: number,
): () => void {
  const tick = () => {
    for (const market of MarketSchema.options) {
      service
        .refresh(market)
        .then((s) => logger.info({ market, source: s.source }, "Prices refreshed"))
        .catch((err) => logger.warn({ market, err: String(err) }, "Scheduled refresh failed"));
    }
  };
  tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref(); // không giữ process sống chỉ vì timer này
  return () => clearInterval(timer);
}
```

**`src/server.ts`**

```ts
import { createApp } from "./app";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { startPriceScheduler } from "./modules/prices/price-scheduler";
import { PriceService } from "./modules/prices/prices.service";
import { allSources } from "./modules/prices/sources";

const ttlMs = env.CACHE_TTL_MINUTES * 60_000;
const priceService = new PriceService(allSources(), { ttlMs });
const stopScheduler = startPriceScheduler(priceService, ttlMs);

const server = createApp({ priceService }).listen(env.PORT, () => {
  logger.info(`Server listening on :${env.PORT}`);
});

const shutdown = (signal: string) => {
  logger.info({ signal }, "Shutting down");
  stopScheduler();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
```

<details><summary><code>tests/scheduler.test.ts</code></summary>

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startPriceScheduler } from "@/modules/prices/price-scheduler";

const HOUR = 3_600_000;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function fakeService() {
  return { refresh: vi.fn(async () => ({ source: "a" }) as never) };
}

describe("startPriceScheduler", () => {
  it("chạy ngay khi start, cho cả world và vn", () => {
    const service = fakeService();
    const stop = startPriceScheduler(service, HOUR);
    expect(service.refresh.mock.calls).toEqual([["world"], ["vn"]]);
    stop();
  });

  it("mỗi giờ chạy lại 1 lần", () => {
    const service = fakeService();
    const stop = startPriceScheduler(service, HOUR);
    vi.advanceTimersByTime(3 * HOUR);
    expect(service.refresh).toHaveBeenCalledTimes(2 * 4); // 2 market x (lần đầu + 3 giờ)
    stop();
  });

  it("stop() rồi thì không chạy nữa", () => {
    const service = fakeService();
    startPriceScheduler(service, HOUR)();
    vi.advanceTimersByTime(5 * HOUR);
    expect(service.refresh).toHaveBeenCalledTimes(2);
  });

  it("refresh lỗi không làm sập scheduler", async () => {
    const service = { refresh: vi.fn(async () => Promise.reject(new Error("down"))) };
    const stop = startPriceScheduler(service, HOUR);
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(service.refresh).toHaveBeenCalledTimes(4);
    stop();
  });
});
```

</details>

<a id="p2-b7"></a>

## Bước 7. Lịch sử giá (Postgres)

Thứ tự viết: `.env.example` → `migrations/001_price_history.sql` → `src/config/env.ts` → `src/db/pool.ts` → `src/db/migrate.ts` → `src/modules/prices/history.repo.ts` → `src/modules/prices/prices.service.ts` → `src/modules/prices/prices.routes.ts` → `src/server.ts`

**`.env.example`**

```bash
NODE_ENV=development
PORT=3000
LOG_LEVEL=debug
CORS_ORIGIN=*
SOURCE_TIMEOUT_MS=5000
CACHE_TTL_MINUTES=60
DATABASE_URL=postgres://app:app@localhost:5433/gold
```

**`migrations/001_price_history.sql`**

```sql
CREATE TABLE price_history (
  id          BIGSERIAL PRIMARY KEY,
  market      TEXT NOT NULL,
  code        TEXT NOT NULL,
  source      TEXT NOT NULL,
  buy         NUMERIC(16, 2) NOT NULL,
  sell        NUMERIC(16, 2),
  unit        TEXT NOT NULL,
  fetched_at  TIMESTAMPTZ NOT NULL
);

-- Truy vấn lịch sử luôn lọc theo market + code + khoảng thời gian.
CREATE INDEX price_history_lookup ON price_history (market, code, fetched_at);
```

**`src/config/env.ts`**

```ts
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  CORS_ORIGIN: z.string().default("*"),
  DATABASE_URL: z.string().min(1),
  SOURCE_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  CACHE_TTL_MINUTES: z.coerce.number().positive().default(60),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment variables:", z.prettifyError(parsed.error));
  process.exit(1);
}

export const env = parsed.data;
```

**`src/db/pool.ts`**

```ts
import pg from "pg";
import { env } from "@/config/env";
import { logger } from "@/config/logger";

export const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  max: 5,
  connectionTimeoutMillis: 5_000,
  statement_timeout: 10_000,
});

pool.on("error", (err) => logger.error({ err }, "Unexpected idle PostgreSQL client error"));
```

**`src/db/migrate.ts`**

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
    await client.query("SELECT pg_advisory_lock(727274)"); // 2 instance khởi động cùng lúc không chạy trùng
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
    const { rows } = await client.query<{ name: string }>("SELECT name FROM schema_migrations");
    const applied = new Set(rows.map((r) => r.name));
    const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();

    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = await readFile(path.join(dir, file), "utf8");
      try {
        await client.query("BEGIN");
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations(name) VALUES ($1)", [file]);
        await client.query("COMMIT");
        logger.info({ file }, "Migration applied");
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      }
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock(727274)").catch(() => {});
    client.release();
  }
}
```

**`src/modules/prices/history.repo.ts`**

```ts
import { pool } from "@/db/pool";
import type { Market, Snapshot } from "./prices.types";

export interface HistoryRow {
  code: string;
  source: string;
  buy: number;
  sell: number | null;
  unit: string;
  fetchedAt: Date;
}

/** Ghi mọi dòng giá của 1 snapshot trong 1 câu INSERT (unnest = biến mảng thành nhiều dòng). */
export async function saveSnapshot(s: Snapshot): Promise<void> {
  await pool.query(
    `INSERT INTO price_history (market, code, source, buy, sell, unit, fetched_at)
     SELECT $1::text, code, $2::text, buy, sell, unit, $3::timestamptz
     FROM unnest($4::text[], $5::numeric[], $6::numeric[], $7::text[]) AS t(code, buy, sell, unit)`,
    [
      s.market,
      s.source,
      s.fetchedAt,
      s.quotes.map((q) => q.code),
      s.quotes.map((q) => q.buy),
      s.quotes.map((q) => q.sell),
      s.quotes.map((q) => q.unit),
    ],
  );
}

/** Lịch sử `days` ngày gần nhất, cũ -> mới (vẽ biểu đồ được luôn). `code` bỏ trống = mọi mã. */
export async function listHistory(
  market: Market,
  days: number,
  code?: string,
): Promise<HistoryRow[]> {
  const { rows } = await pool.query<HistoryRow>(
    `SELECT code, source, buy::float8 AS buy, sell::float8 AS sell, unit, fetched_at AS "fetchedAt"
     FROM price_history
     WHERE market = $1
       AND fetched_at >= now() - make_interval(days => $2)
       AND ($3::text IS NULL OR code = $3)
     ORDER BY fetched_at, code`,
    [market, days, code ?? null],
  );
  return rows;
}
```

**`src/modules/prices/prices.service.ts`**

```ts
import { logger } from "@/config/logger";
import { fetchFirstOk } from "./fallback";
import type { Market, PriceSource, Snapshot } from "./prices.types";

export interface PriceResult extends Snapshot {
  stale: boolean; // true = mọi nguồn đang sập, đây là giá cũ trong cache
}

interface Options {
  ttlMs: number;
  now?: () => number; // test truyền đồng hồ giả
  onFresh?: (s: Snapshot) => Promise<void>; // gọi mỗi khi lấy được giá mới từ nguồn (vd: lưu DB)
}

export class PriceService {
  private readonly cache = new Map<Market, Snapshot>();
  private readonly inflight = new Map<Market, Promise<Snapshot>>();
  private readonly now: () => number;

  constructor(
    private readonly sources: PriceSource[],
    private readonly opts: Options,
  ) {
    this.now = opts.now ?? Date.now;
  }

  /** Còn hạn thì trả cache. Hết hạn thì gọi nguồn; nguồn sập hết thì trả giá cũ (stale). */
  async get(market: Market): Promise<PriceResult> {
    const cached = this.cache.get(market);
    if (cached && this.now() - cached.fetchedAt.getTime() < this.opts.ttlMs) {
      return { ...cached, stale: false };
    }
    try {
      return { ...(await this.refresh(market)), stale: false };
    } catch (err) {
      if (!cached) throw err;
      logger.warn({ market }, "All sources down, serving stale cache");
      return { ...cached, stale: true };
    }
  }

  /** Gọi nguồn ngay, bỏ qua cache. Nhiều lời gọi cùng lúc cho 1 market chỉ gọi nguồn 1 lần. */
  refresh(market: Market): Promise<Snapshot> {
    const running = this.inflight.get(market);
    if (running) return running;
    const p = this.load(market).finally(() => this.inflight.delete(market));
    this.inflight.set(market, p);
    return p;
  }

  private async load(market: Market): Promise<Snapshot> {
    const candidates = this.sources.filter((s) => s.market === market);
    const { source, quotes } = await fetchFirstOk(candidates);
    const snapshot: Snapshot = { market, source, fetchedAt: new Date(this.now()), quotes };
    this.cache.set(market, snapshot);
    try {
      await this.opts.onFresh?.(snapshot);
    } catch (err) {
      // Lưu lịch sử hỏng không được làm hỏng việc trả giá.
      logger.error({ err, market }, "onFresh failed");
    }
    return snapshot;
  }
}
```

**`src/modules/prices/prices.routes.ts`**

```ts
import { Router } from "express";
import { z } from "zod";
import { listHistory } from "./history.repo";
import type { PriceService } from "./prices.service";
import { MarketSchema } from "./prices.types";

const HistoryQuery = z.object({
  days: z.coerce.number().int().min(1).max(365).default(7),
  code: z.string().min(1).max(32).optional(),
});

export function pricesRouter(service: PriceService) {
  const router = Router();

  router.get("/prices/:market", async (req, res) => {
    const market = MarketSchema.parse(req.params.market);
    res.json(await service.get(market));
  });

  router.get("/prices/:market/history", async (req, res) => {
    const market = MarketSchema.parse(req.params.market);
    const { days, code } = HistoryQuery.parse(req.query);
    res.json({ market, days, items: await listHistory(market, days, code) });
  });

  return router;
}
```

**`src/server.ts`**

```ts
import { createApp } from "./app";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { migrate } from "./db/migrate";
import { pool } from "./db/pool";
import { saveSnapshot } from "./modules/prices/history.repo";
import { startPriceScheduler } from "./modules/prices/price-scheduler";
import { PriceService } from "./modules/prices/prices.service";
import { allSources } from "./modules/prices/sources";

async function main() {
  await migrate();

  const ttlMs = env.CACHE_TTL_MINUTES * 60_000;
  const priceService = new PriceService(allSources(), { ttlMs, onFresh: saveSnapshot });
  const stopScheduler = startPriceScheduler(priceService, ttlMs);

  const server = createApp({ priceService }).listen(env.PORT, () => {
    logger.info(`Server listening on :${env.PORT}`);
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, "Shutting down");
    stopScheduler();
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

<details><summary><code>tests/cache.test.ts</code></summary>

```ts
import { describe, expect, it, vi } from "vitest";
import { PriceService } from "@/modules/prices/prices.service";
import type { PriceSource } from "@/modules/prices/prices.types";
import { fakeSource, xau } from "./helpers";

const HOUR = 3_600_000;

/** Service với đồng hồ giả: tăng `clock.t` để giả thời gian trôi. */
function setup(source: PriceSource) {
  const clock = { t: 0 };
  const service = new PriceService([source], { ttlMs: HOUR, now: () => clock.t });
  return { service, clock };
}

describe("cache", () => {
  it("trong 1 tiếng: gọi 2 lần, nguồn chỉ bị gọi 1 lần", async () => {
    const src = fakeSource("a", [xau(1)]);
    const { service, clock } = setup(src);
    await service.get("world");
    clock.t = HOUR - 1;
    await service.get("world");
    expect(src.fetch).toHaveBeenCalledTimes(1);
  });

  it("quá 1 tiếng: gọi lại nguồn", async () => {
    const src = fakeSource("a", [xau(1)]);
    const { service, clock } = setup(src);
    await service.get("world");
    clock.t = HOUR;
    await service.get("world");
    expect(src.fetch).toHaveBeenCalledTimes(2);
  });

  it("100 request cùng lúc khi cache trống: nguồn chỉ bị gọi 1 lần", async () => {
    const src = fakeSource("a", [xau(1)]);
    vi.mocked(src.fetch).mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve([xau(1)]), 10)),
    );
    const { service } = setup(src);
    await Promise.all(Array.from({ length: 100 }, () => service.get("world")));
    expect(src.fetch).toHaveBeenCalledTimes(1);
  });

  it("hết hạn + mọi nguồn sập: trả giá cũ, stale = true", async () => {
    const src = fakeSource("a", [xau(1)]);
    const { service, clock } = setup(src);
    await service.get("world");
    vi.mocked(src.fetch).mockRejectedValue(new Error("down"));
    clock.t = 2 * HOUR;
    expect(await service.get("world")).toMatchObject({ stale: true, quotes: [{ buy: 1 }] });
  });

  it("chưa có cache + mọi nguồn sập: ném lỗi", async () => {
    const { service } = setup(fakeSource("a", new Error("down")));
    await expect(service.get("world")).rejects.toThrow("All price sources failed");
  });

  it("lỗi 1 lần không làm kẹt: lần sau gọi lại được", async () => {
    const src = fakeSource("a", [xau(1)]);
    vi.mocked(src.fetch).mockRejectedValueOnce(new Error("down"));
    const { service } = setup(src);
    await expect(service.get("world")).rejects.toThrow();
    expect(await service.get("world")).toMatchObject({ stale: false });
  });
});

describe("onFresh (hook lưu lịch sử)", () => {
  it("chỉ gọi khi lấy giá mới từ nguồn, không gọi khi trả từ cache", async () => {
    const onFresh = vi.fn(async () => {});
    const service = new PriceService([fakeSource("a", [xau(1)])], { ttlMs: HOUR, onFresh });
    await service.get("world");
    await service.get("world");
    expect(onFresh).toHaveBeenCalledTimes(1);
    expect(onFresh).toHaveBeenCalledWith(expect.objectContaining({ source: "a" }));
  });

  it("onFresh lỗi (DB sập) vẫn trả giá bình thường", async () => {
    const onFresh = vi.fn(async () => Promise.reject(new Error("db down")));
    const service = new PriceService([fakeSource("a", [xau(1)])], { ttlMs: HOUR, onFresh });
    expect(await service.get("world")).toMatchObject({ quotes: [{ buy: 1 }] });
  });
});
```

</details>

<details><summary><code>tests/history.test.ts</code></summary>

```ts
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "@/app";
import { migrate } from "@/db/migrate";
import { pool } from "@/db/pool";
import { saveSnapshot } from "@/modules/prices/history.repo";
import { PriceService } from "@/modules/prices/prices.service";
import type { Quote } from "@/modules/prices/prices.types";

const DAY = 86_400_000;
const sjc = (buy: number): Quote => ({
  code: "SJC_BAR",
  name: "Vàng miếng SJC",
  buy,
  sell: buy + 5_000_000,
  unit: "VND/luong",
});
const ring = (buy: number): Quote => ({ ...sjc(buy), code: "RING_9999", name: "Nhẫn" });
const vn = (daysAgo: number, quotes: Quote[]) =>
  saveSnapshot({
    market: "vn",
    source: "pnj",
    fetchedAt: new Date(Date.now() - daysAgo * DAY),
    quotes,
  });

const app = createApp({ priceService: new PriceService([], { ttlMs: 1 }) });

beforeAll(migrate);
beforeEach(() => pool.query("TRUNCATE price_history"));
afterAll(() => pool.end());

describe("GET /api/prices/:market/history", () => {
  it("lưu rồi đọc lại đúng số, cũ -> mới", async () => {
    await vn(2, [sjc(130_000_000)]);
    await vn(1, [sjc(131_000_000)]);
    const res = await request(app).get("/api/prices/vn/history");
    expect(res.status).toBe(200);
    expect(res.body.items.map((i: { buy: number }) => i.buy)).toEqual([130_000_000, 131_000_000]);
    expect(res.body.items[0]).toMatchObject({ code: "SJC_BAR", sell: 135_000_000, source: "pnj" });
  });

  it("giữ nguyên thời điểm lấy giá (tới mili-giây)", async () => {
    const fetchedAt = new Date(Math.floor((Date.now() - DAY) / 1000) * 1000 + 19); // ...xx.019
    await saveSnapshot({ market: "vn", source: "pnj", fetchedAt, quotes: [sjc(1)] });
    const res = await request(app).get("/api/prices/vn/history");
    expect(res.body.items[0].fetchedAt).toBe(fetchedAt.toISOString());
  });

  it("days=7 bỏ dòng cũ hơn 7 ngày", async () => {
    await vn(10, [sjc(1)]);
    await vn(1, [sjc(2)]);
    const res = await request(app).get("/api/prices/vn/history?days=7");
    expect(res.body.items).toHaveLength(1);
  });

  it("lọc theo code", async () => {
    await vn(1, [sjc(1), ring(2)]);
    const res = await request(app).get("/api/prices/vn/history?code=RING_9999");
    expect(res.body.items).toMatchObject([{ code: "RING_9999", buy: 2 }]);
  });

  it("không lẫn market khác", async () => {
    await vn(1, [sjc(1)]);
    const res = await request(app).get("/api/prices/world/history");
    expect(res.body.items).toEqual([]);
  });

  it("days sai -> 422", async () => {
    const res = await request(app).get("/api/prices/vn/history?days=0");
    expect(res.status).toBe(422);
  });
});
```

</details>

<a id="p2-b8"></a>

## Bước 8. CI/CD: GitHub Actions + deploy lên VPS

Thứ tự viết: `package.json` (thêm `packageManager` nếu chưa có) → `Dockerfile` → `.dockerignore` → `docker-compose.prod.yml` → `Caddyfile` → `.github/workflows/ci.yml` → `.github/workflows/deploy.yml`. Sau đó làm [8.7 Chuẩn bị VPS](#p1-b8).

`Dockerfile` cài `pnpm@12.16.1`: đổi cho khớp với `packageManager` trong `package.json`.

**`Dockerfile`**

```dockerfile
# ---- Stage 1: build (cần devDependencies: typescript, tsc-alias) ----
FROM node:22-alpine AS build
WORKDIR /app
RUN npm install -g pnpm@12.16.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN pnpm build

# ---- Stage 2: chỉ cài dependencies cần lúc chạy ----
FROM node:22-alpine AS prod-deps
WORKDIR /app
RUN npm install -g pnpm@12.16.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod

# ---- Stage 3: image chạy thật (không pnpm, không TypeScript, không source) ----
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY migrations ./migrations
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "--enable-source-maps", "dist/server.js"]
```

**`.dockerignore`**

```
node_modules
dist
coverage
tests
.env
.git
.github
*.log
```

**`docker-compose.prod.yml`**

```yaml
services:
  app:
    image: ${IMAGE}:${IMAGE_TAG:-latest}
    restart: unless-stopped
    env_file: .env
    environment:
      NODE_ENV: production
      DATABASE_URL: postgres://${POSTGRES_USER}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB}
    ports:
      - "127.0.0.1:3000:3000" # chỉ localhost; ra Internet đi qua Caddy
    depends_on:
      db:
        condition: service_healthy

  db:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: ${POSTGRES_DB}
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}"]
      interval: 5s
      timeout: 3s
      retries: 10

  caddy: # reverse proxy + HTTPS tự động (Let's Encrypt)
    image: caddy:2-alpine
    restart: unless-stopped
    environment:
      DOMAIN: ${DOMAIN}
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
      - caddy_config:/config
    depends_on:
      - app

volumes:
  pgdata:
  caddy_data:
  caddy_config:
```

**`Caddyfile`**

```
{$DOMAIN} {
	encode gzip
	reverse_proxy app:3000
}
```

**`.github/workflows/ci.yml`**

```yaml
name: CI

on:
  pull_request:
  workflow_call: # deploy.yml gọi lại workflow này trước khi build image

jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    services:
      postgres: # cho tests/history.test.ts, giống vitest.config.mts: localhost:5433/gold_test
        image: postgres:17-alpine
        env:
          POSTGRES_USER: app
          POSTGRES_PASSWORD: app
          POSTGRES_DB: gold_test
        ports:
          - 5433:5432
        options: >-
          --health-cmd "pg_isready -U app -d gold_test"
          --health-interval 5s
          --health-timeout 3s
          --health-retries 10
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4 # tự đọc version từ "packageManager" trong package.json
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm check
      - run: pnpm typecheck
      - run: pnpm test
      - run: pnpm build
```

**`.github/workflows/deploy.yml`**

```yaml
name: Deploy

on:
  push:
    branches: [main]
  workflow_dispatch: # cho phép bấm tay trên tab Actions

concurrency: # 2 lần push liền nhau: deploy lần lượt, không chồng lên nhau
  group: deploy-production
  cancel-in-progress: false

jobs:
  ci:
    uses: ./.github/workflows/ci.yml

  build:
    needs: ci
    runs-on: ubuntu-latest
    timeout-minutes: 15
    permissions:
      contents: read
      packages: write # để push image lên GHCR
    steps:
      - uses: actions/checkout@v4
      - name: Tên image (GHCR bắt buộc chữ thường)
        run: echo "IMAGE=ghcr.io/${GITHUB_REPOSITORY,,}" >> "$GITHUB_ENV"
      - uses: docker/setup-buildx-action@v3
      - uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - uses: docker/build-push-action@v6
        with:
          context: .
          push: true
          tags: |
            ${{ env.IMAGE }}:${{ github.sha }}
            ${{ env.IMAGE }}:latest
          cache-from: type=gha
          cache-to: type=gha,mode=max

  deploy:
    needs: build
    runs-on: ubuntu-latest
    timeout-minutes: 10
    environment: production
    permissions:
      contents: read
      packages: read # VPS dùng token của job này để pull image
    env:
      SSH_TARGET: ${{ secrets.VPS_USER }}@${{ secrets.VPS_HOST }}
      APP_DIR: /opt/gold-price
    steps:
      - uses: actions/checkout@v4

      - name: Cài SSH key
        run: |
          install -m 700 -d ~/.ssh
          echo "${{ secrets.VPS_SSH_KEY }}" > ~/.ssh/id_ed25519
          chmod 600 ~/.ssh/id_ed25519
          echo "${{ secrets.VPS_KNOWN_HOSTS }}" > ~/.ssh/known_hosts

      - name: Copy file compose + Caddyfile lên VPS
        run: scp docker-compose.prod.yml Caddyfile "$SSH_TARGET:$APP_DIR/"

      - name: Cho VPS đăng nhập GHCR (token chỉ sống trong job này)
        run: |
          echo "${{ secrets.GITHUB_TOKEN }}" \
            | ssh "$SSH_TARGET" docker login ghcr.io -u "${{ github.actor }}" --password-stdin

      - name: Pull image mới + khởi động lại
        run: |
          ssh "$SSH_TARGET" bash -s -- "$APP_DIR" "ghcr.io/${GITHUB_REPOSITORY,,}" "$GITHUB_SHA" <<'EOF'
          set -euo pipefail
          APP_DIR=$1 IMAGE=$2 TAG=$3
          cd "$APP_DIR"

          # Ghi tag vào .env để lần `docker compose up` sau (kể cả chạy tay) vẫn đúng bản này
          sed -i "s|^IMAGE=.*|IMAGE=$IMAGE|; s|^IMAGE_TAG=.*|IMAGE_TAG=$TAG|" .env

          docker compose -f docker-compose.prod.yml pull app
          docker logout ghcr.io
          docker compose -f docker-compose.prod.yml up -d --remove-orphans

          # Chờ app khoẻ: migration chạy lúc khởi động, lỗi thì /health không lên
          for i in $(seq 1 30); do
            if curl -fsS http://127.0.0.1:3000/health; then
              echo; echo "Deployed $TAG"
              docker image prune -f
              exit 0
            fi
            sleep 2
          done
          echo "App không khoẻ sau 60s"
          docker compose -f docker-compose.prod.yml logs --tail 100 app
          exit 1
          EOF
```
