# Phase 2 — Giá vàng VN, cache, tự động cập nhật

[← Phase 1](01-SETUP-NGUON-GIA-THE-GIOI.md) · [README](README.md) · **Phase 2** · [Phase 3: Lịch sử giá (Postgres) →](03-LICH-SU-POSTGRES.md)

Cần làm xong [Phase 1](01-SETUP-NGUON-GIA-THE-GIOI.md) trước. Phase này dùng lại `BaseSource`, `fetchFirstOk` và `PriceService` của phase 1.

| Bước | Nội dung | Hướng dẫn | Đáp án |
| --- | --- | --- | --- |
| 4 | Giá vàng VN | [P1](#p1-b4) | [P2](#p2-b4) |
| 5 | Cache 1 tiếng | [P1](#p1-b5) | [P2](#p2-b5) |
| 6 | Tự động cập nhật | [P1](#p1-b6) | [P2](#p2-b6) |
| | Lỗi hay gặp | [Xem](#loi-hay-gap) | |

**Kết quả của phase:**

| Route | Trả về |
| --- | --- |
| `GET /api/prices/vn` | `SJC_BAR`, `RING_9999` theo VND/lượng (vang.today → PNJ) |
| `GET /api/prices/:market` | Thêm field `stale`. Trong 1 tiếng nguồn chỉ bị gọi 1 lần; mọi nguồn sập thì trả giá cũ |
| (không có route) | Server tự lấy giá lúc khởi động và mỗi giờ sau đó |

---

# PHẦN 1. HƯỚNG DẪN TỰ LÀM

Phần này **không có code đáp án**, chỉ mô tả, cách viết giống [Phase 1](01-SETUP-NGUON-GIA-THE-GIOI.md#p1-b1). Bí quá thì mở Phần 2 cùng bước.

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
- **Các hằng ở đầu file:**
  - `Body`: `data` là mảng object có `masp` (chuỗi), `giamua`, `giaban`. Hai field giá để **`z.unknown()`**, không để `z.number()` (xem cạm bẫy).
  - `Price`: `z.number()`, dùng để parse giá ở dòng mình cần.
  - `MAP`: object có key là mã PNJ, value là `{ code, name }` chuẩn: `SJC` → `{ code: "SJC_BAR", name: "Vàng miếng SJC" }`, `N24K` → `RING_9999` (`Nhẫn trơn 9999`).
- **Hàm phụ `toVndPerLuong(v)`:**
  - **Nhận:** `unknown`.
  - **Trả về:** số VND/lượng.
  - **Làm thế nào:** `Price.parse(v)` (không phải số thì ném `ZodError`) rồi nhân 10 000. Ví dụ `13500` → `135 000 000`.
- **`load()`:**
  1. `this.getJson(<url>, Body)` (URL để biến cục bộ trong `load()`), duyệt `data`.
  2. Dòng nào `masp` không có trong `MAP` → bỏ qua.
  3. Dòng có → đổi `giamua`, `giaban` qua `toVndPerLuong`, tạo `Quote` gồm `code`, `name` lấy từ `MAP` + `buy`, `sell` + `unit: "VND/luong"`.
  4. Trả mảng kết quả.
  - Dòng có trong `MAP` mà giá không phải số → `toVndPerLuong` ném → cả `load()` lỗi → fallback chuyển nguồn. Chỉ dòng **ngoài** `MAP` mới được phép rác.

### 4.3. `src/modules/prices/sources/vang-today.source.ts`: thêm `VangTodayVnSource`

- Dùng lại hằng `URL`, `Item`, `Body` của [bước 3](01-SETUP-NGUON-GIA-THE-GIOI.md#p1-b3) (cùng API). `VangTodayWorldSource` giữ nguyên.
- `name = "vang.today"`, `market = "vn"`.
- **Hằng `VN_MAP`** (cùng dạng `{ code, name }` như `MAP` của PNJ, cùng tên hiển thị): `SJL1L10` → `{ code: "SJC_BAR", name: "Vàng miếng SJC" }`, `SJ9999` → `{ code: "RING_9999", name: "Nhẫn trơn 9999" }`.
- **`load()`:**
  - `this.getJson(URL, Body)`, rồi duyệt **`VN_MAP`** (`Object.entries`), không duyệt `prices`.
  - Với mỗi key, lấy `prices[key]`. Có thì tạo `Quote`: `code`, `name` từ `VN_MAP`, `buy`, `sell` giữ nguyên, `unit: "VND/luong"`. Không có thì bỏ qua.
  - Duyệt theo MAP thì thứ tự kết quả luôn cố định, và chỉ lấy đúng mã mình cần.

### 4.4. `src/modules/prices/sources/index.ts`

Trong `allSources()`, thêm `VangTodayVnSource` rồi `PnjSource` sau 3 nguồn world (theo thứ tự ưu tiên). Service tự lọc theo `market` nên trộn chung 1 mảng với nguồn world không sao.

**Cạm bẫy (gặp thật):**

- PNJ có vài dòng `giaban` là **chuỗi** (`"Liên hệ"`). Nếu schema bắt mọi dòng là số thì **cả response bị từ chối**, dù 2 dòng mình cần vẫn đúng. → Chỉ parse số ở dòng có trong `MAP`. **Chỉ validate chặt phần mình dùng.**
- Giá lệch ×10 hoặc ×1000 là do quên đổi chỉ → lượng hoặc nghìn đồng → đồng.

**Test:**

- `sources.test.ts`, PNJ: response có `SJC`, `N24K` và 1 dòng `9920` giá `"Liên hệ"` → đúng 2 quote (so khớp toàn bộ): SJC 130 000 000 / 135 000 000, nhẫn 127 000 000 / 132 500 000.
- `sources.test.ts`, vang.today (vn): response có `SJL1L10`, `SJ9999`, `XAUUSD` → đúng 2 quote theo thứ tự `SJC_BAR`, `RING_9999`, không lẫn `XAUUSD`.
- `prices.test.ts`, nhóm "market vn": `appWith` 1 nguồn `world` và 1 nguồn `vn` (tham số thứ 3 của `fakeSource`) → `/api/prices/vn` trả `market: "vn"` và `source` của nguồn `vn`.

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

Thêm `CACHE_TTL_MINUTES`: `z.coerce`, số dương (không bắt buộc nguyên), mặc định `60`. `.env.example` thêm dòng `CACHE_TTL_MINUTES=60`.

### 5.2. `src/modules/prices/prices.service.ts`: viết lại `PriceService`

**Kiểu mới:**

- `PriceResult` (interface, export) = `Snapshot` + field `stale: boolean`.
- `Options` (interface, không export):
  - `ttlMs: number`: cache sống bao lâu.
  - `now?: () => number`: đồng hồ. Mặc định `Date.now`; test truyền đồng hồ giả.

**Constructor nhận:** `sources`, `opts: Options`. Lưu field `now` = `opts.now` hoặc `Date.now`.

**State bên trong:**

- `cache`: `Map<Market, Snapshot>`, giá mới nhất của từng market.
- `inflight`: `Map<Market, Promise<Snapshot>>`, lời gọi nguồn **đang chạy** của từng market.

**`get(market)`** (route gọi hàm này)

- **Trả về:** `Promise<PriceResult>`.
- **Ném lỗi:** chỉ khi mọi nguồn sập **và** chưa từng có cache.
- **Làm thế nào:**
  1. Lấy cache của market. Có, và `this.now() - fetchedAt.getTime()` nhỏ hơn `ttlMs` → trả cache với `stale: false`.
  2. Không thì gọi `refresh(market)` trong `try`. Thành công → trả kết quả với `stale: false`.
  3. `catch`:
     - không có cache cũ → ném lại lỗi;
     - có (dù đã hết hạn) → `logger.warn`, trả cache cũ với `stale: true`.

**`refresh(market)`** (bỏ qua cache, luôn gọi nguồn; bước 6 dùng)

- **Trả về:** `Promise<Snapshot>`. Hàm thường, **không** `async`: trả đúng object Promise đang lưu, để mọi người gọi cùng lúc nhận chung 1 Promise.
- **Làm thế nào (single-flight):**
  1. `inflight` đã có Promise cho market này → trả luôn Promise đó.
  2. Chưa có → gọi `load(market)`, gắn `.finally(...)` để xoá khỏi `inflight` khi xong (thành công hay lỗi đều xoá).
  3. Lưu Promise vào `inflight` rồi trả về.

**`load(market)`** (private)

- **Trả về:** `Promise<Snapshot>`.
- **Làm thế nào:**
  1. Lọc nguồn theo market (`filter`), gọi `fetchFirstOk`.
  2. Tạo snapshot với `fetchedAt` = `new Date(this.now())`, **không** dùng `new Date()` trần.
  3. Ghi vào `cache`, rồi trả về.

### 5.3. `src/app.ts`

`PriceService` giờ cần `opts`. Tách giá trị mặc định ra hàm `defaultDeps()` (không export): trả `AppDeps` với service tạo từ `allSources()` và `ttlMs = CACHE_TTL_MINUTES × 60 000`. `createApp(deps = defaultDeps())`.

Test nào tạo `PriceService` thì truyền thêm `{ ttlMs: ... }`: `appWith` trong `prices.test.ts` truyền `{ ttlMs: 60_000 }`.

**Cạm bẫy:**

- Quên xoá khỏi `inflight` trong `finally` → một lần lỗi làm kẹt vĩnh viễn: mọi request sau nhận lại đúng Promise đã reject đó.
- Dùng `Date.now()` trực tiếp → test phải chờ 1 tiếng thật. Mọi chỗ lấy giờ phải đi qua `this.now()`.
- Cache trong RAM mất khi restart và không dùng chung giữa nhiều instance. 1 instance là đủ; nhiều instance thì xem [Mở rộng sau](03-LICH-SU-POSTGRES.md#mo-rong).

**Test (`cache.test.ts`):** hằng `HOUR` (3 600 000 ms). Hàm phụ `setup(source)`: tạo đồng hồ giả `clock = { t: 0 }` và `PriceService([source], { ttlMs: HOUR, now: () => clock.t })`, trả `{ service, clock }`. Muốn thời gian trôi thì sửa `clock.t`. Các case đều gọi `get("world")`:

- gọi → đặt `t` = 1 giờ − 1ms → gọi lại → nguồn chỉ bị gọi **1** lần;
- đặt `t` = đúng 1 giờ → gọi **2** lần;
- 100 lần `get()` cùng lúc (nguồn giả chậm 10ms) → gọi **1** lần;
- có cache, rồi nguồn chuyển sang lỗi, `t` = 2 giờ → `stale: true`, giá cũ;
- chưa có cache + nguồn lỗi → ném `"All price sources failed"`;
- nguồn lỗi đúng 1 lần (`mockRejectedValueOnce`) → lần đầu ném, lần sau trả được giá với `stale: false`.

<a id="p1-b6"></a>

## Bước 6. Tự động cập nhật

**Mục tiêu:** server tự lấy giá lúc khởi động và mỗi giờ sau đó. Người dùng gần như luôn được trả từ cache, không phải chờ gọi nguồn.

### 6.1. `src/modules/prices/price-scheduler.ts`: `startPriceScheduler(service, intervalMs)`

- **Nhận:**
  - `service: Pick<PriceService, "refresh">`: chỉ cần object có hàm `refresh`, không cần cả class → test truyền `{ refresh: vi.fn() }` là đủ.
  - `intervalMs: number`: chu kỳ, đặt bằng TTL.
- **Trả về:** một hàm `() => void`, gọi để dừng khi tắt server (`server.ts` đặt tên là `stopScheduler`).
- **Ném lỗi:** không bao giờ. Lỗi của từng market tự bắt rồi log.
- **Làm thế nào:**
  1. Viết hàm `tick()`: duyệt mọi market trong `MarketSchema.options` (hiện là `["world", "vn"]`; thêm market là tự chạy). Với mỗi market:
     - gọi `service.refresh(market)`;
     - `.then` → `logger.info` market và nguồn đã dùng;
     - `.catch` → `logger.warn` market và lỗi (`String(err)`).
     - **Không `await`** → các market chạy song song.
  2. Gọi `tick()` ngay một lần.
  3. `timer = setInterval(tick, intervalMs)`, rồi gọi `timer.unref()`.
  4. Trả về hàm gọi `clearInterval(timer)`.
- **Vì sao:**
  - Thiếu `.catch` → `unhandledRejection`, Node có thể tắt process.
  - Gọi `refresh` chứ không gọi `get` vì muốn **luôn** lấy mới. Trùng lúc với request của người dùng thì single-flight ([bước 5](#p1-b5)) gộp lại.
  - `unref()`: timer không giữ process sống → tắt server êm, test không treo.

### 6.2. `src/server.ts`

- Thứ tự ở đầu file:
  1. `ttlMs = env.CACHE_TTL_MINUTES × 60 000`.
  2. **Tạo `priceService` ở đây** (`allSources()`, `{ ttlMs }`).
  3. `stopScheduler = startPriceScheduler(priceService, ttlMs)`: scheduler chạy trước cả khi listen.
  4. `createApp({ priceService }).listen(...)`: truyền **cùng một instance**.
- Trong `shutdown`, gọi `stopScheduler()` trước `server.close`. Phần còn lại giữ như bước 1.
- **Vì sao phải chung instance:** nếu `createApp()` tự tạo service riêng thì scheduler làm nóng một cache, còn route đọc một cache khác (lúc nào cũng trống).

**Cạm bẫy:**

- Không cần thư viện cron: chạy "mỗi N phút" thì `setInterval` là đủ. Chỉ dùng cron khi cần "lúc 8h sáng".
- Chạy nhiều instance → mỗi instance có scheduler riêng. 3–4 instance thì chấp nhận được.

**Test (`scheduler.test.ts`):** bật `vi.useFakeTimers()` trong `beforeEach`, tắt (`vi.useRealTimers()`) trong `afterEach`. Hằng `HOUR`; hàm phụ `fakeService()` trả `{ refresh: vi.fn(...) }` resolve ra `{ source: "a" }`. Scheduler chạy với chu kỳ `HOUR`:

- vừa start → `refresh` được gọi với `"world"` rồi `"vn"`;
- tua 3 giờ (`vi.advanceTimersByTime`) → tổng 2 market × 4 lần = 8;
- `stop()` rồi tua 5 giờ → vẫn chỉ 2 lần;
- service riêng có `refresh` luôn reject → tua 1 giờ (bản async: `advanceTimersByTimeAsync`) → vẫn gọi đủ 4 lần.

---

<a id="loi-hay-gap"></a>

# LỖI HAY GẶP (PHASE 2)

| Triệu chứng | Nguyên nhân | Sửa |
| --- | --- | --- |
| PNJ luôn lỗi ZodError | Schema bắt mọi dòng là `number` | Chỉ parse dòng có trong `MAP` |
| Giá VN lệch ×10 hoặc ×1000 | Quên đổi chỉ → lượng hoặc nghìn đồng → đồng | `× 10_000` cho PNJ |
| Test treo không thoát (bước 6) | Timer của scheduler giữ process sống | `timer.unref()` trong `startPriceScheduler` |

---

# PHẦN 2. CODE ĐÁP ÁN

Mỗi bước chỉ liệt kê file **mới hoặc có sửa**, nội dung là **cả file** tại thời điểm cuối bước đó. Test được thu gọn, bấm để mở.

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

[← Phase 1](01-SETUP-NGUON-GIA-THE-GIOI.md) · [README](README.md) · [Phase 3: Lịch sử giá (Postgres) →](03-LICH-SU-POSTGRES.md)
