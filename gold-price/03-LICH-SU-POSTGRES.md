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

Phần này **không có code đáp án**, chỉ mô tả. Mỗi file mở đầu bằng **File này để làm gì**. Mỗi hàm ghi `tên(tham số) → kiểu trả về`, rồi **Để làm gì** (dùng ở route / thao tác nào) và **Làm thế nào** (từng bước, gọi hàm nào). Bí quá thì mở Phần 2 cùng bước.

**Quy ước code** (như phase 1): mọi hàm viết dạng arrow function (`const f = () => {}`, method trong object `f: () => {}`, method trong class `f = () => {}`); giá trị chuỗi dùng ở nhiều chỗ khai báo bằng `enum`.

<a id="p1-b7"></a>

## Bước 7. Lịch sử giá (Postgres)

**Mục tiêu:** tới phase 2, giá chỉ nằm trong cache RAM: biết giá **hiện tại**, không biết hôm qua bao nhiêu. Bước này lưu mỗi lần lấy giá vào Postgres, rồi thêm 1 route để web vẽ biểu đồ giá theo ngày:

```
GET /api/prices/vn/history?days=7&code=SJC_BAR
→ 200
{
  "market": "vn",
  "days": 7,
  "items": [
    { "code": "SJC_BAR", "source": "pnj", "buy": 130000000, "sell": 135000000, "unit": "VND/luong", "fetchedAt": "2026-12-05T08:00:00.000Z" },
    { "code": "SJC_BAR", "source": "pnj", "buy": 131000000, "sell": 136000000, "unit": "VND/luong", "fetchedAt": "2026-12-06T08:00:00.000Z" }
  ]
}
```

- `days`: lấy bao nhiêu ngày gần đây (1–365, mặc định 7).
- `code`: chỉ lấy 1 mã (`SJC_BAR`, `RING_9999`...). Bỏ trống = mọi mã.
- `items` sắp **cũ → mới**, web đưa thẳng vào biểu đồ.

**Khái niệm dùng trong bước này:**

- **Postgres:** cơ sở dữ liệu, lưu dữ liệu xuống đĩa nên restart không mất (khác cache RAM). Chạy bằng `docker compose up -d db` ([Phần 0, mục 0.4](01-SETUP-NGUON-GIA-THE-GIOI.md#buoc-0)), cổng `5433`.
- **Pool (connection pool):** mở sẵn vài kết nối tới Postgres, ai cần chạy SQL thì mượn 1 cái, xong trả lại. Đỡ phải mở kết nối mới cho mỗi câu SQL (chậm).
- **Migration:** file `.sql` tạo / sửa bảng. Mỗi file chạy **đúng 1 lần** trên mỗi DB. Server tự chạy các file chưa chạy lúc khởi động, nên máy ai cũng có bảng giống nhau.
- **Transaction:** nhóm nhiều câu SQL thành 1 khối: `BEGIN` → các câu SQL → `COMMIT` (lưu hết). Lỗi giữa chừng thì `ROLLBACK` (huỷ hết, như chưa chạy câu nào).
- **Repo:** file chỉ chứa câu SQL (`history.repo.ts`). Route và service gọi hàm của repo, không tự viết SQL.

**Luồng chạy:**

```
Ghi (tự động, ~1 lần/giờ/market nhờ scheduler của phase 2):
  PriceService.load(market) → gọi nguồn → ghi cache RAM
                            → await opts.onFresh(snapshot)      (onFresh = saveSnapshot)
                            → INSERT price_history (1 dòng / mã giá)

Đọc (web gọi):
  GET /api/prices/vn/history?days=7 → MarketSchema.parse("vn") = Market.VN → HistoryQuery.parse(query)
    → listHistory(Market.VN, 7, undefined) → SELECT ... ORDER BY fetched_at → 200 { market, days, items }
```

Viết theo thứ tự dưới đây: file bị import viết trước.

### 7.1. `migrations/001_price_history.sql`

**File này để làm gì:** tạo bảng `price_history`. Mỗi lần lấy được giá mới, mỗi mã giá (`SJC_BAR`, `RING_9999`...) thành 1 dòng. Ví dụ lấy giá `vn` lúc 8h ra 2 mã → thêm 2 dòng cùng `fetched_at`.

Tạo thư mục `migrations/` ở gốc project (cạnh `src/`), rồi tạo file này. Tên file bắt đầu bằng số (`001_`) để `migrate()` (7.4) chạy theo đúng thứ tự.

| Cột          | Kiểu                    | Ý nghĩa                                                                                       |
| ------------ | ----------------------- | --------------------------------------------------------------------------------------------- |
| `id`         | `BIGSERIAL PRIMARY KEY` | Số tự tăng, Postgres tự điền                                                                  |
| `market`     | `TEXT NOT NULL`         | Giá trị của enum `Market`: `world` hoặc `vn`                                                  |
| `code`       | `TEXT NOT NULL`         | Giá trị của enum `QuoteCode`: `SJC_BAR`, `RING_9999`, `XAU_USD`                               |
| `source`     | `TEXT NOT NULL`         | Lấy từ nguồn nào (`pnj`, `yahoo`...)                                                          |
| `buy`        | `NUMERIC(16, 2) NOT NULL` | Giá mua. Tiền dùng `NUMERIC` (số thập phân chính xác), **không** dùng `float` (bị sai số kiểu `0.1 + 0.2 = 0.30000000000000004`) |
| `sell`       | `NUMERIC(16, 2)`        | Giá bán. Được `NULL`: giá thế giới chỉ có 1 giá                                               |
| `unit`       | `TEXT NOT NULL`         | Giá trị của enum `Unit`: `VND/luong` hoặc `USD/oz`                                            |
| `fetched_at` | `TIMESTAMPTZ NOT NULL`  | Thời điểm lấy giá (có múi giờ)                                                                |

Cuối file thêm `CREATE INDEX price_history_lookup ON price_history (market, code, fetched_at);`. Câu đọc lịch sử (7.5) luôn lọc theo đúng 3 cột này; có index thì Postgres tìm thẳng, không phải quét cả bảng (bảng tăng ~50 dòng/ngày, vài năm là rất nhiều).

### 7.2. `src/config/env.ts` + `.env.example`

**Để làm gì:** server cần biết địa chỉ Postgres để kết nối.

- `env.ts`: thêm vào `schema` dòng `DATABASE_URL: z.string().min(1)`. **Không có `.default(...)`**: thiếu biến này thì server báo lỗi và thoát ngay lúc khởi động, không đợi tới lúc chạy SQL mới lỗi.
- `.env.example` (rồi copy sang `.env`): thêm dòng `DATABASE_URL=postgres://app:app@localhost:5433/gold`. Dạng `postgres://<user>:<mật khẩu>@<host>:<cổng>/<tên DB>`, khớp `docker-compose.yml` (0.2).
- Test không cần sửa: `vitest.config.mts` (0.2) đã đặt `DATABASE_URL` trỏ tới DB riêng `gold_test`, để test xoá dữ liệu thoải mái mà không đụng DB dev.

### 7.3. `src/db/pool.ts`

**File này để làm gì:** tạo 1 pool kết nối Postgres dùng chung cho cả app. File nào cần chạy SQL thì `import { pool } from "@/db/pool"` rồi `pool.query(sql, params)`.

**`export const pool = new pg.Pool({ ... })`**

- **Làm thế nào:** `import pg from "pg"`, truyền:
  - `connectionString: env.DATABASE_URL`;
  - `max: 5`: tối đa 5 kết nối cùng lúc (app nhỏ, đủ dùng);
  - `connectionTimeoutMillis: 5_000`: chờ mượn kết nối tối đa 5 giây, quá thì báo lỗi thay vì treo;
  - `statement_timeout: 10_000`: 1 câu SQL chạy quá 10 giây thì Postgres tự huỷ.
- Ngay dưới: `pool.on("error", (err) => logger.error({ err }, "Unexpected idle PostgreSQL client error"))`.
- **Vì sao cần `pool.on("error")`:** kết nối đang rảnh bị đứt (ví dụ DB restart) thì pool phát event `error`. Không ai lắng nghe event này thì Node coi là lỗi chưa xử lý và **tắt cả process**.

### 7.4. `src/db/migrate.ts`

**File này để làm gì:** lúc server khởi động, tự chạy các file `migrations/*.sql` chưa chạy. Bước này mới có `001_price_history.sql`; sau này thêm `002_...sql` thì chỉ cần tạo file, restart là bảng mới có.

Đầu file: `const dir = path.resolve(process.cwd(), "migrations")`. Tính từ thư mục chạy lệnh (gốc project), **không** từ vị trí file code: sau khi build, code nằm ở `dist/` nhưng `migrations/` vẫn ở gốc.

**`export const migrate = async ()` → `Promise<void>`**

- **Để làm gì:** đảm bảo DB có đủ bảng trước khi server nhận request. File SQL nào lỗi → ném lỗi → server không khởi động (thà không chạy còn hơn chạy với bảng thiếu).
- **Làm thế nào:**
  1. `const client = await pool.connect()`: mượn **1** kết nối riêng, giữ suốt hàm. Cần vì `BEGIN`/`COMMIT` và lock phải chạy trên cùng 1 kết nối (`pool.query` mỗi lần có thể ra kết nối khác).
  2. Mở `try { ... } finally { ... }`. Trong `try`:
     1. `await client.query("SELECT pg_advisory_lock(727274)")`: khoá theo 1 con số tự chọn. 2 server khởi động cùng lúc thì server sau **đợi** server trước chạy xong, không chạy trùng 1 file 2 lần.
     2. Tạo bảng ghi nhớ file nào đã chạy:

        ```sql
        CREATE TABLE IF NOT EXISTS schema_migrations (
          name TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        ```

     3. `const { rows } = await client.query<{ name: string }>("SELECT name FROM schema_migrations")`, rồi `const applied = new Set(rows.map((r) => r.name))`.
     4. `const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()`: chỉ lấy file `.sql`, sắp theo tên (`001_` trước `002_`).
     5. `for (const file of files)`: `applied.has(file)` thì `continue`. Chưa chạy thì `const sql = await readFile(path.join(dir, file), "utf8")`, rồi:
        - `try`: `BEGIN` → `client.query(sql)` → `client.query("INSERT INTO schema_migrations(name) VALUES ($1)", [file])` → `COMMIT` → `logger.info({ file }, "Migration applied")`;
        - `catch (err)`: `ROLLBACK` rồi `throw err` (các file sau không chạy).
  3. `finally`: `await client.query("SELECT pg_advisory_unlock(727274)").catch(() => {})` (mở khoá; lỗi thì bỏ qua), rồi `client.release()` (trả kết nối cho pool).
- **Vì sao chạy file SQL và `INSERT schema_migrations` chung 1 transaction:** file chạy xong mà ghi tên lỗi thì lần sau chạy lại file → `CREATE TABLE` báo "bảng đã có". Chung transaction thì cả 2 cùng thành công hoặc cùng huỷ.

### 7.5. `src/modules/prices/history.repo.ts`

**File này để làm gì:** 2 câu SQL của bảng `price_history`: **ghi** 1 lần lấy giá (`saveSnapshot`), và **đọc** lịch sử cho route history (`listHistory`).

Đầu file: `import { pool } from "@/db/pool"` và `import type { Market, Snapshot } from "./prices.types"`.

**`export interface HistoryRow`** = `{ code: string; source: string; buy: number; sell: number | null; unit: string; fetchedAt: Date }`: 1 phần tử trong `items` của route history.

**`export const saveSnapshot = async (s: Snapshot)` → `Promise<void>`**

- **Để làm gì:** lưu 1 lần lấy giá vào DB. `Snapshot` (phase 1) = `{ market, source, fetchedAt, quotes }`, `quotes` có nhiều mã. Ví dụ snapshot `vn` lúc 8h có 2 quote `SJC_BAR`, `RING_9999` → thêm 2 dòng. Không ai gọi trực tiếp: `server.ts` (7.8) truyền hàm này vào `PriceService` làm `onFresh`, service tự gọi mỗi khi có giá mới.
- **Làm thế nào:** ghi mọi quote trong **1 câu `INSERT`** (không `for` lặp nhiều câu: 1 câu nhanh hơn, và hoặc ghi hết hoặc không ghi gì):
  1. Gom mỗi cột của `quotes` thành 1 mảng: `s.quotes.map((q) => q.code)`, `...q.buy`, `...q.sell`, `...q.unit`.
  2. Gọi:

     ```
     await pool.query(
       `INSERT INTO price_history (market, code, source, buy, sell, unit, fetched_at)
        SELECT $1::text, code, $2::text, buy, sell, unit, $3::timestamptz
        FROM unnest($4::text[], $5::numeric[], $6::numeric[], $7::text[]) AS t(code, buy, sell, unit)`,
       [s.market, s.source, s.fetchedAt, <mảng code>, <mảng buy>, <mảng sell>, <mảng unit>],
     )
     ```

  - `unnest(mảng1, mảng2, ...)` ghép các mảng thành bảng tạm: phần tử thứ `i` của mỗi mảng thành dòng thứ `i`. Ví dụ `unnest(['SJC_BAR','RING_9999'], [130, 129], ...)` → 2 dòng.
  - `market`, `source`, `fetched_at` giống nhau cho mọi dòng nên truyền 1 giá trị (`$1`, `$2`, `$3`).
  - **Phải ép kiểu** (`::text[]`, `::numeric[]`, `::timestamptz`): Postgres không tự đoán được kiểu của mảng tham số, thiếu là báo lỗi.

**`export const listHistory = async (market: Market, days: number, code?: string)` → `Promise<HistoryRow[]>`**

- **Để làm gì:** route `GET /api/prices/:market/history` (7.7) gọi hàm này để lấy `items`. Ví dụ `listHistory(Market.VN, 7, "SJC_BAR")` = giá SJC của 7 ngày gần nhất, cũ → mới.
- **Làm thế nào:** `const { rows } = await pool.query<HistoryRow>(sql, [market, days, code ?? null])`, rồi `return rows`. `sql`:

  ```sql
  SELECT code, source, buy::float8 AS buy, sell::float8 AS sell, unit, fetched_at AS "fetchedAt"
  FROM price_history
  WHERE market = $1
    AND fetched_at >= now() - make_interval(days => $2)
    AND ($3::text IS NULL OR code = $3)
  ORDER BY fetched_at, code
  ```

  - `now() - make_interval(days => 7)` = thời điểm 7 ngày trước. Chỉ lấy dòng mới hơn thời điểm đó.
  - `($3::text IS NULL OR code = $3)`: lọc `code` **chỉ khi có truyền**. Không truyền `code` thì `$3` là `null` → vế đầu đúng → lấy mọi mã. Vì vậy phải truyền `code ?? null` (`undefined` đổi thành `null`).
  - `buy::float8`: thư viện `pg` trả cột `NUMERIC` về dạng **chuỗi** (`"130000000.00"`, để không mất độ chính xác). Ép sang `float8` thì ra số `130000000`, web khỏi phải đổi.
  - `fetched_at AS "fetchedAt"`: đổi tên cột sang camelCase cho khớp `HistoryRow` và JSON trả ra. Phải có dấu nháy kép, không thì Postgres tự chuyển thành chữ thường `fetchedat`.
  - `ORDER BY fetched_at, code`: cũ → mới; cùng thời điểm thì theo mã.

### 7.6. `src/modules/prices/prices.service.ts`: thêm `onFresh` vào `Options`

**Sửa để làm gì:** cho `PriceService` báo ra ngoài "vừa lấy được giá mới", để `server.ts` cắm `saveSnapshot` vào. `PriceService` **không import gì về DB**: nó chỉ gọi 1 hàm được truyền vào. Sau này muốn bắn webhook hay gửi Telegram khi có giá mới thì cũng cắm vào đây, không sửa service.

**`interface Options`** thêm 1 field không bắt buộc:

- `onFresh?: (s: Snapshot) => Promise<void>`: hàm được gọi **mỗi khi lấy được giá mới từ nguồn** (không gọi khi trả giá từ cache).

**`private load = async (market: Market)`** (sửa hàm của phase 2)

- **Để làm gì:** sau khi lấy giá mới và ghi cache, gọi `onFresh` để lưu DB.
- **Làm thế nào:** ngay sau `this.cache.set(market, snapshot)`, trước `return snapshot`, thêm:

  ```ts
  try {
    await this.opts.onFresh?.(snapshot);
  } catch (err) {
    logger.error({ err, market }, "onFresh failed");
  }
  ```

  - `?.(snapshot)`: chỉ gọi khi có truyền `onFresh`. Test cũ tạo `PriceService` không có `onFresh` vẫn chạy như trước.
  - Có `await` → `get()` / `refresh()` chờ ghi DB xong mới trả.
  - **`try/catch` bắt buộc:** DB sập thì chỉ log lỗi, vẫn `return snapshot`. **Lưu lịch sử hỏng không được làm hỏng việc trả giá.**
- Chỉ `load()` gọi nguồn mới gọi `onFresh`; `get()` trả từ cache thì không → khoảng 1 dòng / mã / giờ (theo TTL cache), không phải 1 dòng mỗi request.

### 7.7. `src/modules/prices/prices.routes.ts`: thêm route history

**Sửa để làm gì:** thêm route `GET /api/prices/:market/history` cho web gọi lấy dữ liệu vẽ biểu đồ.

**`HistoryQuery`** (khai báo ở đầu file, ngoài `pricesRouter`) = schema zod kiểm tra query string:

```ts
const HistoryQuery = z.object({
  days: z.coerce.number().int().min(1).max(365).default(7),
  code: z.string().min(1).max(32).optional(),
});
```

- `HistoryQuery.parse(req.query)`: query đúng → trả object đã làm sạch; sai → ném `ZodError` → error handler (phase 1) trả `422`.
- `z.coerce.number()`: query string **luôn là chuỗi** (`?days=7` → `req.query.days = "7"`). `coerce` đổi `"7"` thành số `7` trước khi kiểm tra. Không có `coerce` thì `"7"` bị báo "không phải số".
- Ví dụ:

| Query                | `parse` trả                         |
| -------------------- | ----------------------------------- |
| (không có)           | `{ days: 7 }`                       |
| `?days=30`           | `{ days: 30 }`                      |
| `?code=SJC_BAR`      | `{ days: 7, code: "SJC_BAR" }`      |
| `?days=0`, `?days=abc`, `?days=400` | ném lỗi → `422`      |

**Route `GET /prices/:market/history`** (trong `pricesRouter`, cạnh route `GET /prices/:market` cũ):

1. `const market = MarketSchema.parse(req.params.market)`: giống route cũ, `market` sai (`/prices/abc/history`) → `422`.
2. `const { days, code } = HistoryQuery.parse(req.query)`.
3. `res.json({ market, days, items: await listHistory(market, days, code) })`.

Import thêm `listHistory` từ `./history.repo` và `z` từ `zod`.

### 7.8. `src/server.ts`: bọc vào `main()`, chạy migration, truyền `onFresh`

**Sửa để làm gì:** lúc khởi động phải chạy migration **trước** khi nhận request, và truyền `saveSnapshot` vào `PriceService`. `migrate()` là hàm `async` cần `await`, nên cả file phải bọc vào 1 hàm `async`: `const main = async () => { ... }`.

**Vì sao phải bọc `main()`:** project build ra CommonJS, mà CommonJS **không cho `await` ở ngoài hàm** (top-level). Viết `await migrate()` thẳng ở đầu file → lỗi `TS1309`.

**Trước (phase 2)** → **sau (bước này):**

```ts
// Trước: code chạy thẳng ở cấp file
const ttlMs = ...;
const priceService = new PriceService(allSources(), { ttlMs });
...

// Sau: mọi thứ nằm trong main()
const main = async () => {
  await migrate();
  const ttlMs = env.CACHE_TTL_MINUTES * 60_000;
  const priceService = new PriceService(allSources(), { ttlMs, onFresh: saveSnapshot });
  ...
};
main().catch(...); // gọi SAU dòng khai báo: const không dùng được trước khi khai báo
```

**`const main = async ()`**, các bước theo đúng thứ tự:

1. `await migrate()`: DB lỗi / SQL lỗi thì ném lỗi ở đây, không start gì cả.
2. `const ttlMs = env.CACHE_TTL_MINUTES * 60_000`.
3. `const priceService = new PriceService(allSources(), { ttlMs, onFresh: saveSnapshot })`: từ giờ mỗi lần có giá mới là lưu DB.
4. `const stopScheduler = startPriceScheduler(priceService, ttlMs)`.
5. `const server = createApp({ priceService }).listen(env.PORT, () => logger.info(...))`.
6. `shutdown(signal)` và 2 dòng `process.on("SIGTERM" / "SIGINT", ...)` cũng nằm **trong** `main`, vì cần biến `server`, `stopScheduler`. `shutdown` sửa 1 chỗ: callback của `server.close` thành `async`, đóng pool trước khi thoát:

   ```ts
   server.close(async () => {
     await pool.end().catch(() => {});
     process.exit(0);
   });
   ```

   `pool.end()` đóng hết kết nối DB; lỗi thì bỏ qua (đằng nào cũng thoát). Timer ép thoát sau 10 giây giữ như cũ.

Cuối file: `main().catch((err) => { logger.fatal({ err }, "Failed to start"); process.exit(1); })`. Ví dụ chưa bật DB → `migrate()` lỗi `ECONNREFUSED` → log rõ ràng rồi thoát, không treo.

**Cạm bẫy:**

- Quên bọc `main` → lỗi `TS1309 top-level await`.
- `onFresh` không bọc `try/catch` → DB sập là API giá cũng sập theo.
- Quên `::float8` → web nhận `buy: "130000000.00"` (chuỗi), cộng trừ ra sai.
- Test ghi DB thật → phải dùng DB riêng `gold_test` (đã đặt ở `vitest.config.mts`), `TRUNCATE` bảng trong `beforeEach` để mỗi test bắt đầu từ bảng trống, và `pool.end()` trong `afterAll` (không đóng pool thì test chạy xong không thoát).

**Test:**

`tests/history.test.ts` (chạy trên DB thật `gold_test`):

- Hàm phụ đầu file:
  - `DAY = 86_400_000` (1 ngày tính bằng ms).
  - `const sjc = (buy: number): Quote => ({ ... })`: mã `QuoteCode.SJC_BAR`, `sell = buy + 5_000_000`, `unit: Unit.VND_LUONG`.
  - `const ring = (buy: number): Quote => ({ ...sjc(buy), code: QuoteCode.RING_9999, name: "Nhẫn" })`.
  - `const vn = (daysAgo: number, quotes: Quote[]) => saveSnapshot({ market: Market.VN, source: "pnj", fetchedAt: <bây giờ lùi daysAgo ngày>, quotes })`.
- `const app = createApp({ priceService: new PriceService([], { ttlMs: 1 }) })`: route history chỉ đọc DB, không dùng service, nên truyền service rỗng.
- `beforeAll(migrate)`, `beforeEach(() => pool.query("TRUNCATE price_history"))`, `afterAll(() => pool.end())`.

| Ca                                                              | Mong đợi                                                                         |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `vn(2, [sjc(130tr)])`, `vn(1, [sjc(131tr)])` → `GET /api/prices/vn/history` | `200`; `buy` theo thứ tự `[130tr, 131tr]`; dòng đầu `code: QuoteCode.SJC_BAR`, `sell: 135tr`, `source: "pnj"` |
| Lưu với `fetchedAt` có mili-giây lẻ (`...xx.019`)               | `items[0].fetchedAt` đúng chuỗi ISO đó (không mất mili-giây)                     |
| `vn(10, ...)`, `vn(1, ...)` → `?days=7`                         | Chỉ 1 dòng (dòng 10 ngày trước bị bỏ)                                            |
| `vn(1, [sjc(1), ring(2)])` → `?code=RING_9999`                  | `[{ code: QuoteCode.RING_9999, buy: 2 }]`                                        |
| Lưu `vn` → `GET /api/prices/world/history`                      | `items: []` (không lẫn market khác)                                              |
| `?days=0`                                                       | `422`                                                                            |

`tests/cache.test.ts`: thêm nhóm `describe("onFresh (hook lưu lịch sử)")`, tạo thẳng `new PriceService([fakeSource("a", [xau(1)])], { ttlMs: HOUR, onFresh })` với `onFresh = vi.fn(async () => {})` (hàm giả, đếm được số lần gọi):

| Ca                                         | Mong đợi                                                             |
| ------------------------------------------ | -------------------------------------------------------------------- |
| `get(Market.WORLD)` 2 lần                  | `onFresh` gọi đúng 1 lần (lần 2 lấy từ cache), với snapshot `source: "a"` |
| `onFresh` reject (`new Error("db down")`)  | `get(Market.WORLD)` vẫn trả giá `quotes: [{ buy: 1 }]`               |

**Kiểm tra cả bước:**

```bash
docker compose up -d db
pnpm typecheck && pnpm check && pnpm test
pnpm dev                                              # log "Migration applied" (file 001_price_history.sql)
curl "localhost:3000/api/prices/vn/history?days=1"    # items có ít nhất 1 dòng (scheduler đã lấy giá lúc khởi động)
docker compose exec db psql -U app -d gold -c "SELECT market, code, buy, fetched_at FROM price_history ORDER BY id DESC LIMIT 5;"
```

---

<a id="them-nguon"></a>

# ★ CÁCH THÊM NGUỒN MỚI

**Để làm gì:** một nguồn giá sập lâu hoặc muốn có thêm nguồn dự phòng. Ví dụ thêm nguồn DOJI cho market `vn`. Nhờ thiết kế ở phase 1–2 (mọi nguồn cùng kế thừa `BaseSource`, service chỉ biết danh sách `PriceSource`), **không phải sửa service, route, cache, fallback hay lịch sử**: chỉ cần 1 file mới + 1 dòng đăng ký.

**1. Tạo `src/modules/prices/sources/doji.source.ts`:**

```ts
import { z } from "zod";
import { Market, type Quote, QuoteCode, Unit } from "../prices.types";
import { BaseSource } from "./base-source";

// Chỉ khai báo những field mình dùng.
const Item = z.object({ code: z.string(), buy: z.number(), sell: z.number() });
const Body = z.object({ items: z.array(Item) });

export class DojiSource extends BaseSource {
  readonly name = "doji";
  readonly market = Market.VN;

  protected load = async (): Promise<Quote[]> => {
    const { items } = await this.getJson("https://api.doji.example/prices", Body);
    const sjc = items.find((i) => i.code === "SJC");
    if (!sjc) return []; // rỗng -> base ném lỗi -> tự chuyển nguồn khác
    return [
      {
        code: QuoteCode.SJC_BAR,
        name: "Vàng miếng SJC",
        buy: sjc.buy,
        sell: sjc.sell,
        unit: Unit.VND_LUONG,
      },
    ];
  };
}
```

- `name`: tên nguồn, hiện ở field `source` trong response và trong bảng `price_history`.
- `market`: nguồn này cho market nào (`Market.VN`). Service chỉ hỏi nguồn có `market` khớp.
- `load = async () => { ... }`: gọi API của DOJI, đổi response về `Quote[]` với **mã chuẩn và đơn vị chuẩn** của app. `getJson(url, schema)` (của `BaseSource`) gọi API, kiểm tra response bằng schema zod, và có sẵn timeout.
- Trả mảng rỗng → `BaseSource` coi là lỗi → fallback tự thử nguồn kế tiếp.

**2. Đăng ký trong `sources/index.ts`:** thêm 1 dòng vào mảng của `allSources()`. **Vị trí trong mảng = độ ưu tiên**: fallback thử từ trên xuống, nguồn đầu tiên trả được giá thì dùng.

```ts
    // vn
    new VangTodayVnSource(),
    new DojiSource(),   // <- mới, ưu tiên thứ 2
    new PnjSource(),
```

**3. Viết test** trong `tests/sources.test.ts`: `mockFetchJson(<response mẫu của DOJI>)` để giả API, gọi `new DojiSource(1000).fetch()` (`1000` = timeout 1 giây cho test), kỳ vọng ra đúng `Quote[]` (đúng mã, đúng đơn vị).

**Checklist cho source mới:**

- [ ] Đơn vị ra đúng `Unit.VND_LUONG` hoặc `Unit.USD_OZ`. So thử với 1 con số thật trên web của nguồn (nhiều nguồn trả theo chỉ hoặc theo nghìn đồng).
- [ ] Mã ra là mã chuẩn trong enum `QuoteCode` (`SJC_BAR`, `RING_9999`, `XAU_USD`), không gõ chuỗi. Mã mới thì thêm vào enum `QuoteCode` trước (thống nhất tên), vì web và bảng lịch sử lọc theo mã.
- [ ] Schema zod chỉ bắt chặt các field mình dùng. Bắt cả field không dùng thì nguồn thêm / đổi field khác là hỏng vô cớ.
- [ ] Cần header (API key, User-Agent) thì truyền qua `getJson(url, schema, { headers })`. Key để trong env, không ghi thẳng vào code.
- [ ] Đã gọi thử API thật 1 lần.

**Thêm market mới** (ví dụ `silver`): thêm `SILVER = "silver"` vào enum `Market` (`prices.types.ts`; `MarketSchema = z.enum(Market)` tự nhận thêm), rồi viết source có `readonly market = Market.SILVER`. Scheduler tự lấy giá cho market mới vì nó lặp qua `Object.values(Market)`; route `/api/prices/silver` và `/api/prices/silver/history` cũng tự chạy.

---

<a id="mo-rong"></a>

# MỞ RỘNG SAU (CHƯA LÀM)

Những thứ chưa cần với app nhỏ chạy 1 instance. Làm khi gặp đúng vấn đề ở cột "Khi nào cần".

| Ý tưởng | Khi nào cần | Gợi ý |
| --- | --- | --- |
| Tạm bỏ qua nguồn vừa sập (_circuit breaker_) | Nguồn chết lâu, lần nào cũng phải chờ hết timeout mới chuyển nguồn khác | Lưu `failedUntil` cho từng nguồn; lỗi thì bỏ qua nguồn đó trong 10 phút |
| Bật/tắt nguồn bằng env | Muốn tắt 1 nguồn mà không sửa code, không deploy lại | `DISABLED_SOURCES=pnj,yahoo`, lọc bỏ trong `allSources()` |
| Redis thay cache RAM | Chạy nhiều instance (mỗi instance có cache RAM riêng, lệch nhau) | Giữ nguyên các hàm public của `PriceService`, chỉ đổi chỗ lưu cache |
| Nạp cache từ DB khi khởi động | Restart xong mà mọi nguồn đang sập → API không có giá nào để trả | Đọc snapshot mới nhất của mỗi market trong `price_history` |
| `GET /api/sources` | Muốn xem nguồn nào đang sống | Trả lần thành công / lỗi gần nhất của từng nguồn |
| Header `Cache-Control` | Giảm tải cho server | `max-age=60` trên route giá: trình duyệt / CDN giữ response 60 giây |
| Deploy không gián đoạn | Không chấp nhận vài giây lỗi lúc deploy | 2 container app sau Caddy (`reverse_proxy app1:3000 app2:3000`), thay lần lượt; scheduler chỉ bật ở 1 container (thêm env `SCHEDULER_ENABLED`) |
| Theo dõi uptime | Muốn biết ngay khi API chết | UptimeRobot / Better Stack gọi `https://<domain>/health` mỗi 5 phút, lỗi thì báo |

---

<a id="loi-hay-gap"></a>

# LỖI HAY GẶP (PHASE 3)

| Triệu chứng | Nguyên nhân | Sửa |
| --- | --- | --- |
| `pnpm dev` báo `Failed to start` kèm `ECONNREFUSED ...:5433` | Chưa bật Postgres | `docker compose up -d db` |
| Test báo `database "gold_test" does not exist` | Chưa tạo DB cho test | Chạy lệnh tạo `gold_test` ở [Phần 0](01-SETUP-NGUON-GIA-THE-GIOI.md#buoc-0) |
| `buy` trả về là chuỗi `"130000000.00"` | `pg` trả cột `NUMERIC` dạng chuỗi | Trong `SELECT` viết `buy::float8 AS buy` (cả `sell`) |
| `fetchedAt` không có trong response, chỉ có `fetchedat` | Alias không có nháy kép, Postgres chuyển thành chữ thường | `fetched_at AS "fetchedAt"` |
| `could not determine data type of parameter $3` | Tham số `NULL` / mảng không ép kiểu | Thêm `::text`, `::text[]`, `::numeric[]`... |
| Test chạy xong không thoát (treo) | Pool chưa đóng | `afterAll(() => pool.end())` |
| `TS1309 top-level await` | `server.ts` build ra CommonJS, không cho `await` ngoài hàm | Bọc vào `const main = async () => { ... }` (7.8) |
| Migration sửa rồi mà DB không đổi | File đã có trong `schema_migrations`, không chạy lại | Không sửa file đã chạy; tạo file mới `002_...sql` |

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
export const migrate = async (): Promise<void> => {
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
};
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
export const saveSnapshot = async (s: Snapshot): Promise<void> => {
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
};

/** Lịch sử `days` ngày gần nhất, cũ -> mới (vẽ biểu đồ được luôn). `code` bỏ trống = mọi mã. */
export const listHistory = async (
  market: Market,
  days: number,
  code?: string,
): Promise<HistoryRow[]> => {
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
};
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
  get = async (market: Market): Promise<PriceResult> => {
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
  };

  /** Gọi nguồn ngay, bỏ qua cache. Nhiều lời gọi cùng lúc cho 1 market chỉ gọi nguồn 1 lần. */
  refresh = (market: Market): Promise<Snapshot> => {
    const running = this.inflight.get(market);
    if (running) return running;
    const p = this.load(market).finally(() => this.inflight.delete(market));
    this.inflight.set(market, p);
    return p;
  };

  private load = async (market: Market): Promise<Snapshot> => {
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
  };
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

export const pricesRouter = (service: PriceService) => {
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
};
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

const main = async () => {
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
};

main().catch((err) => {
  logger.fatal({ err }, "Failed to start");
  process.exit(1);
});
```

<details><summary><code>tests/cache.test.ts</code></summary>

```ts
import { describe, expect, it, vi } from "vitest";
import { PriceService } from "@/modules/prices/prices.service";
import { Market, type PriceSource } from "@/modules/prices/prices.types";
import { fakeSource, xau } from "./helpers";

const HOUR = 3_600_000;

/** Service với đồng hồ giả: tăng `clock.t` để giả thời gian trôi. */
const setup = (source: PriceSource) => {
  const clock = { t: 0 };
  const service = new PriceService([source], { ttlMs: HOUR, now: () => clock.t });
  return { service, clock };
};

describe("cache", () => {
  it("trong 1 tiếng: gọi 2 lần, nguồn chỉ bị gọi 1 lần", async () => {
    const src = fakeSource("a", [xau(1)]);
    const { service, clock } = setup(src);
    await service.get(Market.WORLD);
    clock.t = HOUR - 1;
    await service.get(Market.WORLD);
    expect(src.fetch).toHaveBeenCalledTimes(1);
  });

  it("quá 1 tiếng: gọi lại nguồn", async () => {
    const src = fakeSource("a", [xau(1)]);
    const { service, clock } = setup(src);
    await service.get(Market.WORLD);
    clock.t = HOUR;
    await service.get(Market.WORLD);
    expect(src.fetch).toHaveBeenCalledTimes(2);
  });

  it("100 request cùng lúc khi cache trống: nguồn chỉ bị gọi 1 lần", async () => {
    const src = fakeSource("a", [xau(1)]);
    vi.mocked(src.fetch).mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve([xau(1)]), 10)),
    );
    const { service } = setup(src);
    await Promise.all(Array.from({ length: 100 }, () => service.get(Market.WORLD)));
    expect(src.fetch).toHaveBeenCalledTimes(1);
  });

  it("hết hạn + mọi nguồn sập: trả giá cũ, stale = true", async () => {
    const src = fakeSource("a", [xau(1)]);
    const { service, clock } = setup(src);
    await service.get(Market.WORLD);
    vi.mocked(src.fetch).mockRejectedValue(new Error("down"));
    clock.t = 2 * HOUR;
    expect(await service.get(Market.WORLD)).toMatchObject({ stale: true, quotes: [{ buy: 1 }] });
  });

  it("chưa có cache + mọi nguồn sập: ném lỗi", async () => {
    const { service } = setup(fakeSource("a", new Error("down")));
    await expect(service.get(Market.WORLD)).rejects.toThrow("All price sources failed");
  });

  it("lỗi 1 lần không làm kẹt: lần sau gọi lại được", async () => {
    const src = fakeSource("a", [xau(1)]);
    vi.mocked(src.fetch).mockRejectedValueOnce(new Error("down"));
    const { service } = setup(src);
    await expect(service.get(Market.WORLD)).rejects.toThrow();
    expect(await service.get(Market.WORLD)).toMatchObject({ stale: false });
  });
});

describe("onFresh (hook lưu lịch sử)", () => {
  it("chỉ gọi khi lấy giá mới từ nguồn, không gọi khi trả từ cache", async () => {
    const onFresh = vi.fn(async () => {});
    const service = new PriceService([fakeSource("a", [xau(1)])], { ttlMs: HOUR, onFresh });
    await service.get(Market.WORLD);
    await service.get(Market.WORLD);
    expect(onFresh).toHaveBeenCalledTimes(1);
    expect(onFresh).toHaveBeenCalledWith(expect.objectContaining({ source: "a" }));
  });

  it("onFresh lỗi (DB sập) vẫn trả giá bình thường", async () => {
    const onFresh = vi.fn(async () => Promise.reject(new Error("db down")));
    const service = new PriceService([fakeSource("a", [xau(1)])], { ttlMs: HOUR, onFresh });
    expect(await service.get(Market.WORLD)).toMatchObject({ quotes: [{ buy: 1 }] });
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
import { Market, type Quote, QuoteCode, Unit } from "@/modules/prices/prices.types";

const DAY = 86_400_000;
const sjc = (buy: number): Quote => ({
  code: QuoteCode.SJC_BAR,
  name: "Vàng miếng SJC",
  buy,
  sell: buy + 5_000_000,
  unit: Unit.VND_LUONG,
});
const ring = (buy: number): Quote => ({ ...sjc(buy), code: QuoteCode.RING_9999, name: "Nhẫn" });
const vn = (daysAgo: number, quotes: Quote[]) =>
  saveSnapshot({
    market: Market.VN,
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
    expect(res.body.items[0]).toMatchObject({
      code: QuoteCode.SJC_BAR,
      sell: 135_000_000,
      source: "pnj",
    });
  });

  it("giữ nguyên thời điểm lấy giá (tới mili-giây)", async () => {
    const fetchedAt = new Date(Math.floor((Date.now() - DAY) / 1000) * 1000 + 19); // ...xx.019
    await saveSnapshot({ market: Market.VN, source: "pnj", fetchedAt, quotes: [sjc(1)] });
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
    expect(res.body.items).toMatchObject([{ code: QuoteCode.RING_9999, buy: 2 }]);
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
