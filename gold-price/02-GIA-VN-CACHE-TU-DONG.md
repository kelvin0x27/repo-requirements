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

Phần này **không có code đáp án**, chỉ mô tả. Mỗi file mở đầu bằng **File này để làm gì**. Mỗi hàm ghi `tên(tham số) → kiểu trả về`, rồi **Để làm gì** (dùng ở route / tình huống nào) và **Làm thế nào** (từng bước, gọi hàm nào). Bí quá thì mở Phần 2 cùng bước.

**Quy ước code** (như phase 1): mọi hàm viết dạng arrow function (`const f = () => {}`, method trong object `f: () => {}`, method trong class `f = () => {}`); giá trị chuỗi dùng ở nhiều chỗ khai báo bằng `enum`.

<a id="p1-b4"></a>

## Bước 4. Giá vàng VN

**Mục tiêu:** gọi `GET /api/prices/vn` ra giá vàng miếng SJC và nhẫn trơn 9999, theo **VND/lượng**:

```json
{
  "market": "vn",
  "source": "vang.today",
  "fetchedAt": "2026-12-07T08:00:00.000Z",
  "quotes": [
    { "code": "SJC_BAR",   "name": "Vàng miếng SJC", "buy": 130000000, "sell": 135000000, "unit": "VND/luong" },
    { "code": "RING_9999", "name": "Nhẫn trơn 9999", "buy": 127000000, "sell": 132500000, "unit": "VND/luong" }
  ]
}
```

Nguồn: vang.today (thử trước), PNJ (dự phòng khi vang.today lỗi).

**Việc chính của bước này là _chuẩn hoá_ (đưa dữ liệu mỗi nơi một kiểu về cùng 1 dạng).** Mỗi nguồn đặt mã và đơn vị riêng. Ra khỏi source thì phải cùng dạng `Quote` (phase 1), nên `PriceService`, route, `fetchFirstOk` **không phải sửa gì**: chỉ thêm 2 class nguồn mới.

| | Mã SJC | Mã nhẫn 9999 | Đơn vị nguồn trả | Đổi về VND/lượng |
| --- | --- | --- | --- | --- |
| vang.today | `SJL1L10` | `SJ9999` | VND/lượng | giữ nguyên |
| PNJ | `SJC` | `N24K` | nghìn đồng/chỉ | × 1000 (ra đồng) × 10 (1 lượng = 10 chỉ) = **× 10 000** |
| **Mã chuẩn của mình** | `SJC_BAR` | `RING_9999` | | |

**Luồng khi gọi `GET /api/prices/vn`:**

```
route: MarketSchema.parse("vn") → Market.VN   ← 4.1 thêm VN vào enum, không thì 422
  → PriceService.get(Market.VN)
  → lọc nguồn có market = Market.VN: [VangTodayVnSource, PnjSource]   ← 4.4
  → fetchFirstOk: thử VangTodayVnSource.fetch() ── lỗi ──→ thử PnjSource.fetch()
                                                └ ok → trả quotes
```

### 4.1. `src/modules/prices/prices.types.ts`

**Sửa để làm gì:** route kiểm tra `:market` trên URL bằng `MarketSchema.parse(req.params.market)`, mà `MarketSchema = z.enum(Market)`. Hiện enum `Market` chỉ có `WORLD`, nên `/api/prices/vn` bị `422`. Giá VN cũng cần mã và đơn vị mới.

- **Làm thế nào:** thêm phần tử vào 3 enum (không phải sửa `MarketSchema`, nó tự nhận thêm):
  - `Market`: thêm `VN = "vn"`.
  - `QuoteCode`: thêm `SJC_BAR = "SJC_BAR"` (vàng miếng SJC), `RING_9999 = "RING_9999"` (nhẫn trơn 9999).
  - `Unit`: thêm `VND_LUONG = "VND/luong"`.

### 4.2. `src/modules/prices/sources/pnj.source.ts`: `PnjSource`

**File này để làm gì:** lấy giá vàng VN từ API của PNJ, đổi mã và đơn vị của PNJ về dạng `Quote` chuẩn. Đây là nguồn dự phòng: chỉ được gọi khi vang.today lỗi.

API: `GET https://edge-api.pnj.io/ecom-frontend/v1/get-gold-price?zone=00`, trả về (rút gọn):

```json
{ "data": [
  { "masp": "SJC",  "giamua": 13000, "giaban": 13500 },
  { "masp": "N24K", "giamua": 12700, "giaban": 13250 },
  { "masp": "9920", "giamua": 12487, "giaban": "Liên hệ" }
] }
```

`masp` = mã sản phẩm, `giamua` = giá mua vào, `giaban` = giá bán ra, đơn vị **nghìn đồng/chỉ**. Để ý dòng `9920` có `giaban` là **chuỗi** `"Liên hệ"`.

Đầu file: `import { z } from "zod"`, `import { Market, type Quote, QuoteCode, Unit } from "../prices.types"`, `import { BaseSource } from "./base-source"`.

**`Body`** = `z.object({ data: z.array(z.object({ masp: z.string(), giamua: z.unknown(), giaban: z.unknown() })) })`

- **Để làm gì:** schema kiểm tra response của PNJ (truyền vào `this.getJson`). Chỉ kiểm tra khung: có mảng `data`, mỗi dòng có `masp` là chuỗi.
- **Vì sao 2 field giá là `z.unknown()` (nhận mọi thứ), không phải `z.number()`:** dòng `9920` có giá `"Liên hệ"`. Viết `z.number()` thì `parse` báo lỗi **cả response**, dù 2 dòng mình cần (`SJC`, `N24K`) vẫn đúng. Giá chỉ kiểm tra ở dòng mình dùng (xem `toVndPerLuong`).

**`Price`** = `z.number()`: dùng trong `toVndPerLuong` để kiểm tra 1 giá là số.

**`const toVndPerLuong = (v: unknown)` → `number`**

- **Để làm gì:** đổi 1 giá của PNJ (nghìn đồng/chỉ) sang VND/lượng. Ví dụ `13500` → `135 000 000`.
- **Làm thế nào:** `const toVndPerLuong = (v: unknown) => Price.parse(v) * 10_000`. `v` không phải số (ví dụ `"Liên hệ"`) thì `Price.parse` ném `ZodError`.

**`MAP`**: `Record<string, { code: QuoteCode; name: string }>`

- **Để làm gì:** bảng đổi mã PNJ sang mã chuẩn, đồng thời là danh sách **dòng mình cần**. Mã không có trong `MAP` thì bỏ qua.
- **Làm thế nào:**

  ```ts
  const MAP: Record<string, { code: QuoteCode; name: string }> = {
    SJC: { code: QuoteCode.SJC_BAR, name: "Vàng miếng SJC" },
    N24K: { code: QuoteCode.RING_9999, name: "Nhẫn trơn 9999" },
  };
  ```

**`export class PnjSource extends BaseSource`**

- `readonly name = "pnj"`, `readonly market = Market.VN`. `Market.VN` để `PriceService` chỉ dùng nguồn này cho `/api/prices/vn`.

**`protected load = async ()` → `Promise<Quote[]>`**

- **Để làm gì:** gọi API PNJ, trả 2 quote `SJC_BAR`, `RING_9999`. `BaseSource.fetch()` (phase 1) gọi `load()` rồi lọc giá ≤ 0; không còn quote nào thì ném `"no valid quotes"`.
- **Làm thế nào:**
  1. `const url = "https://edge-api.pnj.io/ecom-frontend/v1/get-gold-price?zone=00"`.
  2. `const { data } = await this.getJson(url, Body)`: gọi API và kiểm tra bằng `Body`.
  3. `const quotes: Quote[] = []`, rồi `for (const item of data)`:
     - `const m = MAP[item.masp]`; không có (`!m`) → `continue` (bỏ dòng này).
     - `const buy = toVndPerLuong(item.giamua)`, `const sell = toVndPerLuong(item.giaban)`.
     - `quotes.push({ ...m, buy, sell, unit: Unit.VND_LUONG })`. `...m` = chép `code`, `name` từ `MAP`.
  4. `return quotes`.
- **Dòng có trong `MAP` mà giá không phải số:** `toVndPerLuong` ném lỗi → cả `load()` lỗi → `fetchFirstOk` coi nguồn này hỏng. Đúng ý: giá của dòng mình cần mà sai thì không được trả ra. Chỉ dòng **ngoài** `MAP` mới được phép rác.

### 4.3. `src/modules/prices/sources/vang-today.source.ts`: thêm `VangTodayVnSource`

**Sửa để làm gì:** API vang.today (đã dùng ở [bước 3](01-SETUP-NGUON-GIA-THE-GIOI.md#p1-b3) để lấy giá thế giới `XAUUSD`) trả luôn giá vàng VN trong cùng response. Thêm 1 class nữa trong file này để đọc phần giá VN. Đây là nguồn VN được thử **trước**.

Response (rút gọn), giá VN đã là VND/lượng:

```json
{ "success": true, "prices": {
  "XAUUSD":  { "buy": 3590,      "sell": 0 },
  "SJL1L10": { "buy": 130000000, "sell": 135000000 },
  "SJ9999":  { "buy": 128800000, "sell": 134800000 }
} }
```

Dùng lại hằng `URL`, `Item`, `Body` đã có ở đầu file (cùng API). Import thêm `Market`, `QuoteCode`, `Unit` nếu chưa có.

**`VN_MAP`**: cùng dạng với `MAP` của PNJ, cùng tên hiển thị:

```ts
const VN_MAP: Record<string, { code: QuoteCode; name: string }> = {
  SJL1L10: { code: QuoteCode.SJC_BAR, name: "Vàng miếng SJC" },
  SJ9999: { code: QuoteCode.RING_9999, name: "Nhẫn trơn 9999" },
};
```

**`export class VangTodayVnSource extends BaseSource`**: `readonly name = "vang.today"`, `readonly market = Market.VN`.

**`protected load = async ()` → `Promise<Quote[]>`**

- **Để làm gì:** lấy 2 giá `SJL1L10`, `SJ9999` trong `prices`, đổi sang mã chuẩn. Bỏ qua mọi mã khác (`XAUUSD`...).
- **Làm thế nào:**
  1. `const { prices } = await this.getJson(URL, Body)`.
  2. `const quotes: Quote[] = []`, rồi `for (const [key, m] of Object.entries(VN_MAP))` (duyệt `VN_MAP`, **không** duyệt `prices`):
     - `const item = prices[key]`.
     - Có `item` → `quotes.push({ ...m, buy: item.buy, sell: item.sell, unit: Unit.VND_LUONG })`. Không có thì bỏ qua.
  3. `return quotes`.
- **Vì sao duyệt `VN_MAP` chứ không duyệt `prices`:** thứ tự kết quả luôn là `SJC_BAR` rồi `RING_9999` (test so đúng thứ tự), và chỉ lấy đúng mã mình cần.

### 4.4. `src/modules/prices/sources/index.ts`

**Sửa để làm gì:** `allSources()` là danh sách mọi nguồn mà `PriceService` dùng. Thêm 2 nguồn VN vào thì `/api/prices/vn` mới có nguồn để gọi.

- **Làm thế nào:** trong mảng `allSources()` trả về, sau 3 nguồn world, thêm `new VangTodayVnSource()` rồi `new PnjSource()` (import 2 class này). Đứng trước = được thử trước.
- Trộn nguồn world và vn chung 1 mảng không sao: `PriceService` lọc theo `market` trước khi gọi `fetchFirstOk`.

**Cạm bẫy (gặp thật):**

- PNJ có vài dòng `giaban` là **chuỗi** (`"Liên hệ"`). Schema bắt mọi dòng là số → **cả response bị từ chối**, PNJ lúc nào cũng "hỏng". → Chỉ kiểm tra số ở dòng có trong `MAP`. **Chỉ validate chặt phần mình dùng.**
- Giá lệch ×10 hoặc ×1000 → quên đổi chỉ → lượng (×10) hoặc nghìn đồng → đồng (×1000).

**Test:**

| File / nhóm | Làm gì | Mong đợi |
| --- | --- | --- |
| `sources.test.ts`, `pnj` | `mockFetchJson` trả 3 dòng `SJC`, `N24K`, `9920` (giá `"Liên hệ"`), gọi `new PnjSource(1000).fetch()` | Đúng 2 quote (`toEqual`): SJC 130 000 000 / 135 000 000, nhẫn 127 000 000 / 132 500 000 |
| `sources.test.ts`, `vang.today (vn)` | Response có `SJL1L10`, `SJ9999`, `XAUUSD` | Đúng 2 quote theo thứ tự `SJC_BAR`, `RING_9999`, không lẫn `XAUUSD` |
| `prices.test.ts`, `market vn` | `appWith(["w", [xau(1)], Market.WORLD], ["v", [xau(2)], Market.VN])` (tham số thứ 3 của `fakeSource` là market), gọi `/api/prices/vn` | `market: Market.VN`, `source: "v"` |

<a id="p1-b5"></a>

## Bước 5. Cache 1 tiếng

**Mục tiêu:** trong 1 tiếng, nguồn chỉ bị gọi **1 lần** dù có bao nhiêu request. Response có thêm field `stale`:

```json
{ "market": "world", "source": "gold-api", "fetchedAt": "...", "quotes": [ ... ], "stale": false }
```

`stale: true` = mọi nguồn đang sập, đây là giá cũ lấy từ cache.

**Thuật ngữ của bước này:**

- **Cache:** lưu tạm kết quả lần trước trong RAM để lần sau trả luôn, không gọi nguồn lại.
- **TTL** (_time to live_): cache sống bao lâu. Ở đây 60 phút.
- **Stale:** "cũ", đã quá TTL.

**3 kỹ thuật cần làm:**

| Kỹ thuật | Không có thì sao | Cách làm |
| --- | --- | --- |
| **TTL cache** | Mỗi request gọi nguồn 1 lần → chậm, nguồn chặn vì gọi quá nhiều | `Map` market → `Snapshot`. `now - fetchedAt < ttl` thì trả cache |
| **Single-flight** | Cache vừa hết hạn, 100 request tới cùng lúc → cả 100 cùng thấy hết hạn → 100 lần gọi nguồn (_cache stampede_) | `Map` market → `Promise` đang chạy. Đã có thì trả **cùng Promise đó**; xong thì xoá |
| **Stale-if-error** | Cache hết hạn đúng lúc mọi nguồn sập → web trắng trang | Có cache cũ thì trả nó kèm `stale: true`; không có mới ném lỗi (503) |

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

### 5.1. `src/config/env.ts`

**Để làm gì:** cho đổi TTL cache bằng env, không phải sửa code.

| Biến | Mặc định | Khai báo zod | Ý nghĩa |
| --- | --- | --- | --- |
| `CACHE_TTL_MINUTES` | `60` | `z.coerce.number().positive().default(60)` | Cache sống bao nhiêu phút. Không bắt buộc số nguyên (`0.5` = 30 giây, tiện khi thử) |

`.env.example` thêm dòng `CACHE_TTL_MINUTES=60`.

### 5.2. `src/modules/prices/prices.service.ts`: viết lại `PriceService`

**File này để làm gì:** route gọi `service.get(market)` để lấy giá. Phase 1, mỗi lần `get` là gọi nguồn. Giờ `get` trả cache nếu còn hạn, và mọi chỗ gọi nguồn đều đi qua 1 chỗ (`refresh`) để gộp các lời gọi trùng nhau.

```
get(market) ─ hết hạn ─→ refresh(market) ─ chưa ai chạy ─→ load(market) → fetchFirstOk → ghi cache
                              ▲
scheduler (bước 6) ───────────┘  gọi refresh trực tiếp, bỏ qua cache
```

Đầu file thêm `import { logger } from "@/config/logger"`.

**Kiểu mới:**

- **`export interface PriceResult extends Snapshot { stale: boolean }`**: kết quả `get` trả cho route = `Snapshot` (phase 1) + `stale`.
- **`interface Options { ttlMs: number; now?: () => number }`**:
  - `ttlMs`: cache sống bao nhiêu mili giây.
  - `now`: hàm trả giờ hiện tại (mili giây). Không truyền thì dùng `Date.now`. Test truyền đồng hồ giả để "tua" thời gian mà không phải chờ 1 tiếng thật.

**`constructor(private readonly sources: PriceSource[], private readonly opts: Options)`** (sửa: từ bước này **bắt buộc** truyền `opts`)

- **Để làm gì:** service cần biết cache sống bao lâu (`ttlMs`) và lấy giờ từ đâu (`now`). Truyền từ ngoài vào: app chạy thật truyền `ttlMs` từ env; test truyền `ttlMs` nhỏ và đồng hồ giả.
- **Làm thế nào:**

  Trước (phase 1):

  ```ts
  export class PriceService {
    constructor(private readonly sources: PriceSource[]) {}
  }
  ```

  Sau (các method `get`, `refresh`, `load` viết bên dưới, đều dạng arrow `x = async (...) => {}`):

  ```ts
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
  }
  ```

  - `private readonly opts` ngay trong tham số = TypeScript tự tạo field `this.opts` và gán giá trị.
  - `opts.now ?? Date.now`: `??` lấy vế phải khi vế trái là `undefined`. Từ đây mọi chỗ cần giờ hiện tại đều gọi `this.now()`.
  - Gán `this.now` trong thân constructor, **không** viết `private readonly now = this.opts.now ?? Date.now` ở dòng khai báo field: field được khởi tạo **trước** khi `opts` được gán, lúc đó `this.opts` chưa có.
  - `cache`: giá mới nhất của từng market. `inflight`: lời gọi nguồn **đang chạy** của từng market.
- **Phải sửa theo:** mọi chỗ `new PriceService(sources)` thiếu `opts` sẽ báo lỗi TypeScript:
  - `app.ts` (5.3);
  - `appWith` trong `tests/prices.test.ts`: `new PriceService(sources.map((s) => fakeSource(...s)), { ttlMs: 60_000 })`.

**`get = async (market: Market)` → `Promise<PriceResult>`**

- **Để làm gì:** route `GET /api/prices/:market` gọi hàm này (`res.json(await service.get(market))`, không phải sửa route). Còn hạn thì trả cache; hết hạn thì lấy mới; lấy mới lỗi thì trả cache cũ. Chỉ ném lỗi khi mọi nguồn sập **và** chưa từng có cache.
- **Làm thế nào:**
  1. `const cached = this.cache.get(market)`.
  2. `cached` có và `this.now() - cached.fetchedAt.getTime() < this.opts.ttlMs` → `return { ...cached, stale: false }`.
  3. `try { return { ...(await this.refresh(market)), stale: false } }`.
  4. `catch (err)`:
     - `!cached` (chưa từng có giá) → `throw err` (error handler trả 503 như phase 1);
     - có (dù đã hết hạn) → `logger.warn({ market }, "All sources down, serving stale cache")`, `return { ...cached, stale: true }`.

**`refresh = (market: Market)` → `Promise<Snapshot>`**

- **Để làm gì:** gọi nguồn ngay, bỏ qua cache. `get` gọi khi cache hết hạn; scheduler (bước 6) gọi mỗi giờ. Nhiều lời gọi cùng lúc cho 1 market thì chỉ gọi nguồn **1 lần** (single-flight).
- **Làm thế nào:**
  1. `const running = this.inflight.get(market)`. Có → `return running` (người đến sau chờ chung kết quả).
  2. Chưa có → `const p = this.load(market).finally(() => this.inflight.delete(market))`. `.finally` chạy khi xong, dù thành công hay lỗi.
  3. `this.inflight.set(market, p)`, `return p`.
- **Không viết `async`** (`refresh = (market: Market): Promise<Snapshot> => { ... }`): hàm `async` luôn bọc kết quả vào 1 Promise **mới**. Phải trả **đúng** object `p` đang lưu, để mọi người gọi cùng lúc nhận chung 1 Promise.

**`private load = async (market: Market)` → `Promise<Snapshot>`**

- **Để làm gì:** gọi nguồn thật (thử lần lượt tới khi được), rồi ghi kết quả vào cache. Chỉ `refresh` gọi hàm này.
- **Làm thế nào:**
  1. `const candidates = this.sources.filter((s) => s.market === market)`.
  2. `const { source, quotes } = await fetchFirstOk(candidates)`.
  3. `const snapshot: Snapshot = { market, source, fetchedAt: new Date(this.now()), quotes }`. Dùng `this.now()`, **không** `new Date()`: test tua đồng hồ giả thì `fetchedAt` phải theo đồng hồ đó.
  4. `this.cache.set(market, snapshot)`, `return snapshot`.

### 5.3. `src/app.ts`

**Sửa để làm gì:** `PriceService` giờ cần `opts`, nên chỗ `app.ts` tự tạo service mặc định phải truyền `ttlMs` lấy từ env.

**`const defaultDeps = ()` → `AppDeps`** (mới) và **`export const createApp = (deps: AppDeps = defaultDeps())`** (sửa)

- **Để làm gì:** gom việc "tạo service thật" vào 1 hàm. `createApp()` không truyền gì (app chạy thật) thì dùng `defaultDeps()`; test truyền `{ priceService }` của mình.
- **Làm thế nào:**

  Trước (phase 1):

  ```ts
  export const createApp = (deps: AppDeps = { priceService: new PriceService(allSources()) }) => {
  ```

  Sau:

  ```ts
  const defaultDeps = (): AppDeps => ({
    priceService: new PriceService(allSources(), { ttlMs: env.CACHE_TTL_MINUTES * 60_000 }),
  });

  export const createApp = (deps: AppDeps = defaultDeps()) => {
  ```

  - `CACHE_TTL_MINUTES * 60_000`: phút → mili giây.
  - `defaultDeps` phải khai báo **trên** `createApp`: `const` không dùng được trước dòng khai báo (khác `function`).
  - Giá trị mặc định của tham số chỉ được tính khi **không truyền** `deps`. Test truyền `deps` thì `defaultDeps()` không chạy, không tạo service thật.
  - Phần thân `createApp` giữ như phase 1.

**Cạm bẫy:**

- Quên xoá khỏi `inflight` trong `.finally` → 1 lần lỗi làm kẹt vĩnh viễn: mọi request sau nhận lại đúng Promise đã lỗi đó, không bao giờ gọi nguồn lại.
- Dùng `Date.now()` trực tiếp thay vì `this.now()` → test không tua được thời gian, phải chờ 1 tiếng thật.
- Cache nằm trong RAM: restart là mất, nhiều instance thì mỗi cái 1 cache riêng. 1 instance là đủ; nhiều instance thì xem [Mở rộng sau](03-LICH-SU-POSTGRES.md#mo-rong).

**Test (`tests/cache.test.ts`):**

- Hằng `HOUR = 3_600_000` (1 giờ tính bằng mili giây).
- Hàm phụ `const setup = (source: PriceSource)` → `{ service, clock }`: `const clock = { t: 0 }`, `const service = new PriceService([source], { ttlMs: HOUR, now: () => clock.t })`. Muốn thời gian trôi thì gán `clock.t = ...`.
- Đếm số lần gọi nguồn bằng `expect(src.fetch).toHaveBeenCalledTimes(n)` (`fakeSource` dùng `vi.fn`).

| Ca (đều gọi `service.get(Market.WORLD)`) | Mong đợi |
| --- | --- |
| Gọi → `clock.t = HOUR - 1` → gọi lại | Nguồn bị gọi **1** lần |
| Gọi → `clock.t = HOUR` → gọi lại | **2** lần |
| 100 lần `get` cùng lúc (`Promise.all`), nguồn giả chậm 10ms | **1** lần |
| Gọi → nguồn chuyển sang lỗi (`mockRejectedValue`) → `clock.t = 2 * HOUR` → gọi | `stale: true`, giá cũ |
| Chưa có cache + nguồn lỗi | Ném `"All price sources failed"` |
| Nguồn lỗi đúng 1 lần (`mockRejectedValueOnce`) | Lần đầu ném; lần sau trả giá, `stale: false` |

<a id="p1-b6"></a>

## Bước 6. Tự động cập nhật

**Mục tiêu:** server tự lấy giá lúc khởi động và mỗi giờ sau đó. Cache luôn có sẵn giá mới, người dùng gần như không bao giờ phải chờ gọi nguồn.

```
khởi động ─→ refresh(Market.WORLD), refresh(Market.VN)   ← cache có giá ngay
   +1 giờ ─→ refresh(Market.WORLD), refresh(Market.VN)
   +2 giờ ─→ ...
request người dùng ─→ get() ─→ gần như luôn trúng cache
```

### 6.1. `src/modules/prices/price-scheduler.ts`: `startPriceScheduler(service, intervalMs)`

**File này để làm gì:** chạy việc "lấy giá mới cho mọi market" ngay lúc gọi và lặp lại theo chu kỳ.

**`export const startPriceScheduler = (service: Pick<PriceService, "refresh">, intervalMs: number)` → `() => void`**

- **Để làm gì:** `server.ts` gọi 1 lần lúc khởi động. Trả về hàm dừng (`stop`), gọi khi tắt server. Không bao giờ ném lỗi: lỗi của từng market tự bắt rồi ghi log.
- **Tham số:**
  - `service: Pick<PriceService, "refresh">`: `Pick` = chỉ lấy hàm `refresh` của kiểu `PriceService`. Hàm này chỉ cần "thứ có `refresh`", nên test truyền `{ refresh: vi.fn() }` là đủ, không phải tạo cả service.
  - `intervalMs`: bao lâu chạy 1 lần. `server.ts` đặt bằng TTL cache.
- **Làm thế nào:**
  1. Viết `const tick = () => { ... }`: `for (const market of Object.values(Market))` (`Object.values` của 1 enum chuỗi = mảng giá trị `[Market.WORLD, Market.VN]`; sau này thêm market vào enum là tự chạy). Import `Market` từ `./prices.types`:

     ```ts
     service
       .refresh(market)
       .then((s) => logger.info({ market, source: s.source }, "Prices refreshed"))
       .catch((err) => logger.warn({ market, err: String(err) }, "Scheduled refresh failed"));
     ```

     **Không `await`** → các market chạy song song.
  2. Gọi `tick()` ngay 1 lần.
  3. `const timer = setInterval(tick, intervalMs)`, rồi `timer.unref()`.
  4. `return () => clearInterval(timer)`.
- **Vì sao:**
  - Thiếu `.catch` → Promise lỗi không ai bắt (_unhandled rejection_), Node có thể tắt cả process.
  - Gọi `refresh` chứ không gọi `get`: `get` thấy cache còn hạn thì không làm gì. Scheduler muốn **luôn** lấy mới. Nếu trùng lúc với request người dùng thì single-flight ([bước 5](#p1-b5)) gộp lại, nguồn vẫn chỉ bị gọi 1 lần.
  - `unref()`: timer này không giữ process sống. Không có thì tắt server không thoát được, test treo.

### 6.2. `src/server.ts`

**Sửa để làm gì:** tạo `PriceService` 1 lần ở đây, đưa **cùng 1 object** cho cả scheduler lẫn app.

- **Làm thế nào:** đầu file (import `PriceService`, `allSources`, `startPriceScheduler`):
  1. `const ttlMs = env.CACHE_TTL_MINUTES * 60_000`.
  2. `const priceService = new PriceService(allSources(), { ttlMs })`.
  3. `const stopScheduler = startPriceScheduler(priceService, ttlMs)`: scheduler chạy trước cả khi listen.
  4. `const server = createApp({ priceService }).listen(env.PORT, ...)`: truyền đúng `priceService` vừa tạo.
  5. Trong `shutdown(signal)`: gọi `stopScheduler()` **trước** `server.close(...)`. Phần còn lại như phase 1.
- **Vì sao phải chung 1 object:** nếu gọi `createApp()` không truyền gì, app tự tạo service riêng (`defaultDeps()`). Khi đó scheduler làm đầy cache của service A, còn route đọc cache của service B (luôn trống) → scheduler chạy vô ích.

**Cạm bẫy:**

- Không cần thư viện cron: chạy "mỗi N phút" thì `setInterval` là đủ. Chỉ dùng cron khi cần chạy theo giờ cố định ("8h sáng mỗi ngày").
- Chạy nhiều instance → mỗi instance 1 scheduler, nguồn bị gọi nhiều hơn. 3–4 instance vẫn chấp nhận được.

**Test (`tests/scheduler.test.ts`):**

- `beforeEach(() => vi.useFakeTimers())`, `afterEach(() => vi.useRealTimers())`. _Fake timers_ = vitest thay `setInterval` bằng bản giả, `vi.advanceTimersByTime(ms)` để tua thời gian ngay lập tức.
- Hằng `HOUR`. Hàm phụ `const fakeService = () => ({ refresh: vi.fn(async () => ({ source: "a" }) as never) })`. Scheduler chạy với chu kỳ `HOUR`.

| Ca | Mong đợi |
| --- | --- |
| Vừa start | `refresh` được gọi với `Market.WORLD` rồi `Market.VN` (`mock.calls` = `[[Market.WORLD], [Market.VN]]`) |
| `vi.advanceTimersByTime(3 * HOUR)` | Tổng 2 market × 4 lần (lần đầu + 3 giờ) = **8** |
| Gọi `stop()` ngay rồi tua 5 giờ | Vẫn **2** (chỉ lần đầu) |
| `refresh` luôn reject, `await vi.advanceTimersByTimeAsync(HOUR)` | Vẫn gọi đủ **4** lần, không sập |

---

<a id="loi-hay-gap"></a>

# LỖI HAY GẶP (PHASE 2)

| Triệu chứng | Nguyên nhân | Sửa |
| --- | --- | --- |
| PNJ luôn lỗi `ZodError`, `/api/prices/vn` chỉ ra vang.today | `Body` bắt mọi dòng giá là `z.number()`, dòng `"Liên hệ"` làm hỏng cả response | Giá để `z.unknown()`, chỉ `Price.parse` ở dòng có trong `MAP` (4.2) |
| Giá VN lệch ×10 hoặc ×1000 | Quên đổi chỉ → lượng hoặc nghìn đồng → đồng | PNJ nhân `10_000` (4.2) |
| `/api/prices/vn` → 422 | Chưa thêm `VN = "vn"` vào enum `Market` | 4.1 |
| TypeScript báo thiếu tham số ở `new PriceService(...)` | Bước 5 bắt buộc truyền `opts` | Truyền `{ ttlMs }` (5.2) |
| Lỗi nguồn 1 lần rồi giá không bao giờ cập nhật lại | Không xoá `inflight` khi Promise lỗi | `.finally(() => this.inflight.delete(market))` (5.2) |
| Scheduler chạy nhưng API vẫn chậm như gọi nguồn | `server.ts` gọi `createApp()` không truyền `priceService` → 2 service, 2 cache | `createApp({ priceService })` (6.2) |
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

export enum Market {
  WORLD = "world",
  VN = "vn",
}
/** Kiểm tra `:market` trên URL: chỉ nhận giá trị có trong enum `Market`. */
export const MarketSchema = z.enum(Market);

/** Mã chuẩn của mình cho từng loại vàng (nguồn nào cũng đổi về mã này). */
export enum QuoteCode {
  XAU_USD = "XAU_USD",
  SJC_BAR = "SJC_BAR",
  RING_9999 = "RING_9999",
}

export enum Unit {
  USD_OZ = "USD/oz",
  VND_LUONG = "VND/luong",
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

**`src/modules/prices/sources/pnj.source.ts`**

```ts
import { z } from "zod";
import { Market, type Quote, QuoteCode, Unit } from "../prices.types";
import { BaseSource } from "./base-source";

// Chỉ ép kiểu chặt các dòng mình dùng: PNJ có vài dòng khác trả giá dạng chuỗi.
const Body = z.object({
  data: z.array(z.object({ masp: z.string(), giamua: z.unknown(), giaban: z.unknown() })),
});
const Price = z.number();

// PNJ trả "nghìn đồng / chỉ". 1 lượng = 10 chỉ  =>  VND/lượng = giá * 1000 * 10.
const toVndPerLuong = (v: unknown) => Price.parse(v) * 10_000;

// Mã của PNJ -> mã chuẩn của mình.
const MAP: Record<string, { code: QuoteCode; name: string }> = {
  SJC: { code: QuoteCode.SJC_BAR, name: "Vàng miếng SJC" },
  N24K: { code: QuoteCode.RING_9999, name: "Nhẫn trơn 9999" },
};

export class PnjSource extends BaseSource {
  readonly name = "pnj";
  readonly market = Market.VN;

  protected load = async (): Promise<Quote[]> => {
    const url = "https://edge-api.pnj.io/ecom-frontend/v1/get-gold-price?zone=00";
    const { data } = await this.getJson(url, Body);
    const quotes: Quote[] = [];
    for (const item of data) {
      const m = MAP[item.masp];
      if (!m) continue;
      const buy = toVndPerLuong(item.giamua);
      const sell = toVndPerLuong(item.giaban);
      quotes.push({ ...m, buy, sell, unit: Unit.VND_LUONG });
    }
    return quotes;
  };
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

// vang.today trả sẵn VND/lượng, chỉ cần đổi mã.
const VN_MAP: Record<string, { code: QuoteCode; name: string }> = {
  SJL1L10: { code: QuoteCode.SJC_BAR, name: "Vàng miếng SJC" },
  SJ9999: { code: QuoteCode.RING_9999, name: "Nhẫn trơn 9999" },
};

export class VangTodayVnSource extends BaseSource {
  readonly name = "vang.today";
  readonly market = Market.VN;

  protected load = async (): Promise<Quote[]> => {
    const { prices } = await this.getJson(URL, Body);
    const quotes: Quote[] = [];
    for (const [key, m] of Object.entries(VN_MAP)) {
      const item = prices[key];
      if (item) quotes.push({ ...m, buy: item.buy, sell: item.sell, unit: Unit.VND_LUONG });
    }
    return quotes;
  };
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
export const allSources = (): PriceSource[] => [
  // world
  new GoldApiSource(),
  new YahooSource(),
  new VangTodayWorldSource(),
  // vn
  new VangTodayVnSource(),
  new PnjSource(),
];
```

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

describe("market vn", () => {
  it("chỉ dùng nguồn của market vn", async () => {
    const app = appWith(["w", [xau(1)], Market.WORLD], ["v", [xau(2)], Market.VN]);
    const res = await request(app).get("/api/prices/vn");
    expect(res.body).toMatchObject({ market: Market.VN, source: "v" });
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
import { QuoteCode, Unit } from "@/modules/prices/prices.types";
import { YahooSource } from "@/modules/prices/sources/yahoo.source";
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
        code: QuoteCode.SJC_BAR,
        name: "Vàng miếng SJC",
        buy: 130_000_000,
        sell: 135_000_000,
        unit: Unit.VND_LUONG,
      },
      {
        code: QuoteCode.RING_9999,
        name: "Nhẫn trơn 9999",
        buy: 127_000_000,
        sell: 132_500_000,
        unit: Unit.VND_LUONG,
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
      { code: QuoteCode.SJC_BAR, buy: 130_000_000 },
      { code: QuoteCode.RING_9999, sell: 134_800_000 },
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
    return snapshot;
  };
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

export const createApp = (deps: AppDeps = defaultDeps()) => {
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

describe("market vn", () => {
  it("chỉ dùng nguồn của market vn", async () => {
    const app = appWith(["w", [xau(1)], Market.WORLD], ["v", [xau(2)], Market.VN]);
    const res = await request(app).get("/api/prices/vn");
    expect(res.body).toMatchObject({ market: Market.VN, source: "v" });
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
import { Market } from "./prices.types";

/**
 * Cập nhật giá mọi market ngay khi gọi, rồi lặp lại mỗi `intervalMs`.
 * Trả về hàm `stop()` để dừng khi tắt server.
 */
export const startPriceScheduler = (
  service: Pick<PriceService, "refresh">,
  intervalMs: number,
): (() => void) => {
  const tick = () => {
    for (const market of Object.values(Market)) {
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
};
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
import { Market } from "@/modules/prices/prices.types";

const HOUR = 3_600_000;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const fakeService = () => ({ refresh: vi.fn(async () => ({ source: "a" }) as never) });

describe("startPriceScheduler", () => {
  it("chạy ngay khi start, cho cả world và vn", () => {
    const service = fakeService();
    const stop = startPriceScheduler(service, HOUR);
    expect(service.refresh.mock.calls).toEqual([[Market.WORLD], [Market.VN]]);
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
