# Phase 3 — Lịch sử giá (Postgres)

[← Phase 2](02-GIA-VN-CACHE-TU-DONG.md) · [README](README.md) · **Phase 3** · [Deploy →](README.md#deploy)

Cần làm xong phase 1–2 trước, và Postgres đang chạy ([Phần 0, mục 0.4](01-SETUP-NGUON-GIA-THE-GIOI.md#buoc-0)). Phase này dùng lại `PriceService` (bước 5) và `server.ts` (bước 6).

| Bước | Nội dung | Hướng dẫn | Đáp án |
| --- | --- | --- | --- |
| 7 | Lịch sử giá (Postgres) | [P1](#p1-b7) | [P2](#p2-b7) |
| ★ | **Cách thêm nguồn mới** | [Xem](#them-nguon) | |
| | Mở rộng sau | [Xem](#mo-rong) | |
| | Lỗi hay gặp | [Xem](#loi-hay-gap) | |

**Kết quả của phase:**

| Route | Trả về |
| --- | --- |
| `GET /api/prices/:market/history?days=7&code=SJC_BAR` | `{ market, days, items }`, `items` sắp cũ → mới |
| (không có route) | Mỗi lần lấy được giá mới từ nguồn thì ghi vào bảng `price_history` |

---

# PHẦN 1. HƯỚNG DẪN TỰ LÀM

Phần này **không có code đáp án**, chỉ mô tả, cách viết giống [Phase 1](01-SETUP-NGUON-GIA-THE-GIOI.md#p1-b1). Bí quá thì mở Phần 2 cùng bước.

<a id="p1-b7"></a>

## Bước 7. Lịch sử giá (Postgres)

**Mục tiêu:** mỗi lần lấy giá mới từ nguồn thì ghi vào DB. `GET /api/prices/:market/history?days=7&code=SJC_BAR`. Cần DB đang chạy ([Phần 0, mục 0.4](01-SETUP-NGUON-GIA-THE-GIOI.md#buoc-0)).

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

Thêm index `price_history_lookup` trên `(market, code, fetched_at)` vì query lịch sử luôn lọc đúng 3 cột này.

### 7.2. `src/config/env.ts`

Thêm `DATABASE_URL`: chuỗi không rỗng, **không có default**. Thiếu là không chạy. `.env.example` thêm dòng `DATABASE_URL=postgres://app:app@localhost:5433/gold`. Test không cần sửa gì: `vitest.config.mts` (0.2) đã đặt `DATABASE_URL` trỏ tới `gold_test`.

### 7.3. `src/db/pool.ts`: export `pool`

- Một `pg.Pool` với:
  - `connectionString` lấy từ `env.DATABASE_URL`;
  - `max`: 5 connection;
  - `connectionTimeoutMillis`: 5s;
  - `statement_timeout`: 10s.
- Lắng nghe event `"error"` của pool rồi `logger.error`. Thiếu cái này thì một connection rảnh bị đứt sẽ làm crash process.

### 7.4. `src/db/migrate.ts`: `migrate()`

- **Nhận:** không. Đọc các file trong thư mục của hằng `dir` = `migrations/` tính từ `process.cwd()` (`path.resolve`), **không** tính từ vị trí file code.
- **Trả về:** `Promise<void>`.
- **Ném lỗi:** file SQL nào lỗi thì rollback file đó rồi ném ra (server không khởi động).
- **Làm thế nào:**
  1. Lấy 1 client từ pool (`pool.connect()`). Gọi `pg_advisory_lock(<số cố định>)` (đáp án dùng `727274`) → 2 instance khởi động cùng lúc không chạy trùng migration.
  2. Tạo bảng `schema_migrations` nếu chưa có: `name` (khoá chính), `applied_at` (mặc định `now()`). Bảng này ghi file nào đã chạy.
  3. Đọc tên các file đã chạy vào `Set` `applied`. Đọc danh sách `files` trong `dir`: chỉ lấy `.sql`, sắp theo tên.
  4. Mỗi file chưa có trong `applied`:
     - `BEGIN` → chạy nội dung file → ghi tên vào `schema_migrations` → `COMMIT` → `logger.info`;
     - lỗi → `ROLLBACK`, ném tiếp (các file sau không chạy).
  5. `finally`: `pg_advisory_unlock` (lỗi thì bỏ qua), `client.release()`.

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
- **Trả về:** `Promise<HistoryRow[]>`, với `HistoryRow` (interface, export) = `{ code, source, buy: number, sell: number | null, unit: string, fetchedAt: Date }`. Sắp **cũ → mới** để web vẽ biểu đồ được luôn.
- **Làm thế nào:**
  1. `WHERE`:
     - `market` khớp;
     - `fetched_at` trong `days` ngày gần đây (`now() - make_interval(days => ...)`);
     - lọc `code` chỉ khi có truyền: viết dạng "tham số là NULL **hoặc** code bằng tham số", truyền `code ?? null`.
  2. `ORDER BY fetched_at, code`.
  3. `buy`, `sell` ép sang `float8`: `pg` trả `NUMERIC` về dạng **chuỗi** (`"130000000.00"`), ép để web nhận số.
  4. Đặt alias cột `fetched_at` thành `"fetchedAt"` cho khớp JSON camelCase.

### 7.6. `src/modules/prices/prices.service.ts`: thêm hook `onFresh`

- `Options` thêm `onFresh?: (s: Snapshot) => Promise<void>`. Hàm này được gọi **mỗi khi lấy được giá mới từ nguồn**.
- **Làm thế nào:**
  1. Trong `load()`, sau khi ghi cache, gọi `this.opts.onFresh?.(snapshot)` (nếu có) và `await`. Vì có `await`, `refresh()`/`get()` chờ ghi DB xong mới trả.
  2. Bọc lời gọi trong `try/catch`: lỗi thì `logger.error` rồi bỏ qua, vẫn trả snapshot.
- `get()`, `refresh()` giữ nguyên như bước 5.
- **Vì sao:**
  - Service không biết DB là gì, chỉ báo "có giá mới đây". Sau này muốn bắn webhook hay gửi Telegram thì cũng cắm vào đây.
  - **Lưu lịch sử hỏng không được làm hỏng việc trả giá.**
  - Chỉ gọi khi lấy mới từ nguồn, không gọi khi trả từ cache → khoảng 1 dòng/mã/giờ.

### 7.7. `src/modules/prices/prices.routes.ts`: thêm route history

- **Hằng `HistoryQuery`** (schema của query, ở đầu file):
  - `days`: dùng `z.coerce` (query luôn là chuỗi), số nguyên 1–365, mặc định 7.
  - `code`: chuỗi 1–32 ký tự, không bắt buộc.
- **Route `GET /prices/:market/history`:**
  1. Validate `market` như route cũ.
  2. `HistoryQuery.parse(req.query)` lấy `days`, `code`. `days=0` → `ZodError` → 422.
  3. Gọi `listHistory(market, days, code)`.
  4. Trả `{ market, days, items }`.

### 7.8. `src/server.ts`

- Bọc toàn bộ vào `async function main()`, vì CommonJS không có `await` ở top-level.
- Thứ tự trong `main`:
  1. `await migrate()`. Lỗi ở đây thì không start gì cả.
  2. `ttlMs`, rồi tạo `priceService` với `{ ttlMs, onFresh: saveSnapshot }`.
  3. `stopScheduler = startPriceScheduler(priceService, ttlMs)`.
  4. `server = createApp({ priceService }).listen(...)`.
  5. `shutdown` và 2 `process.on(...)` cũng nằm trong `main` (cần biến `server`, `stopScheduler`).
- `shutdown`: `stopScheduler()`. Callback của `server.close` thành `async`: `await pool.end()` (bỏ qua lỗi) rồi `exit(0)`. Timer ép thoát 10s giữ như cũ.
- `main()` lỗi → `logger.fatal` rồi `exit(1)`.

**Cạm bẫy:**

- Quên bọc `main()` → lỗi `TS1309 top-level await`.
- Test ghi DB thật → dùng DB riêng `gold_test`:
  - `TRUNCATE` trong `beforeEach`;
  - `pool.end()` trong `afterAll` (không thì test treo).

**Test:**

- `history.test.ts` (DB thật):
  - hằng `DAY`; hàm phụ `sjc(buy)` tạo quote `SJC_BAR` có `sell = buy + 5 000 000`, `ring(buy)` là bản `RING_9999` của nó (`name` `"Nhẫn"`), `vn(daysAgo, quotes)` gọi `saveSnapshot` cho market `vn`, nguồn `pnj`, `fetchedAt` lùi `daysAgo` ngày;
  - `app` dùng `PriceService([], { ttlMs: 1 })` (route history không đụng tới service);
  - `beforeAll(migrate)`, `beforeEach` `TRUNCATE price_history`, `afterAll` `pool.end()`;
  - lưu 2 snapshot (2 ngày và 1 ngày trước) → đọc ra đúng `buy`, cũ → mới; dòng đầu có đúng `code`, `sell`, `source`;
  - `fetchedAt` có phần mili-giây lẻ (`.019`) → trả về đúng chuỗi ISO đó;
  - `days=7` bỏ dòng 10 ngày trước;
  - `?code=RING_9999` chỉ ra nhẫn;
  - `/world/history` không lẫn dòng `vn`;
  - `days=0` → 422.
- `cache.test.ts`:
  - nhóm mới "onFresh (hook lưu lịch sử)", tạo thẳng `PriceService` với `{ ttlMs: HOUR, onFresh }` (`onFresh` là `vi.fn`);
  - `get()` 2 lần → `onFresh` chỉ gọi 1 lần (lần 2 lấy từ cache), với snapshot có `source: "a"`;
  - `onFresh` reject → `get()` vẫn trả giá.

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

---

<a id="loi-hay-gap"></a>

# LỖI HAY GẶP (PHASE 3)

| Triệu chứng | Nguyên nhân | Sửa |
| --- | --- | --- |
| `ECONNREFUSED :5433` | Chưa bật DB | `docker compose up -d db` |
| `buy` trả về là chuỗi `"130000000.00"` | `pg` trả `NUMERIC` dạng chuỗi | `buy::float8 AS buy` |
| Test treo không thoát | Pool chưa đóng | `afterAll(() => pool.end())` |
| `TS1309 top-level await` | `server.ts` là CommonJS | Bọc vào `async function main()` |

---

# PHẦN 2. CODE ĐÁP ÁN

Mỗi bước chỉ liệt kê file **mới hoặc có sửa**, nội dung là **cả file** tại thời điểm cuối bước đó. Test được thu gọn, bấm để mở.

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

[← Phase 2](02-GIA-VN-CACHE-TU-DONG.md) · [README](README.md) · [Deploy →](README.md#deploy)
