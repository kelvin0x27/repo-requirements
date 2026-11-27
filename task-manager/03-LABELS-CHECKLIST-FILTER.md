# Task Board 3/4 — Labels, người được giao, checklist, lọc card

[← 02: Lists, cards, kéo thả](02-LISTS-CARDS.md) · **03** · [04: Test tích hợp, CI, OpenAPI →](04-TEST-CI-OPENAPI.md)

File này gắn thêm các thứ "bám vào card": label (CRUD theo board, gắn/gỡ idempotent), người được giao, checklist và tiến độ, rồi bộ lọc card có `WHERE` động an toàn. Cần làm xong [02](02-LISTS-CARDS.md) trước.

| Bước | Nội dung | Hướng dẫn | Đáp án |
| --- | --- | --- | --- |
| 8 | Labels và người được giao | [P1](#p1-b8) | [P2](#p2-b8) |
| 9 | Checklist và tiến độ | [P1](#p1-b9) | [P2](#p2-b9) |
| 10 | Lọc card | [P1](#p1-b10) | [P2](#p2-b10) |
| | Lỗi hay gặp | [Xem](#loi-hay-gap) | |

---

# PHẦN 1. HƯỚNG DẪN TỰ LÀM (không code)

Mỗi bước gồm: **Mục tiêu** → **Làm theo thứ tự** → **Khái niệm** → **Kỹ thuật/thuật toán** (hộp riêng) → **Cạm bẫy** → **Tự kiểm tra** (checklist review).

---

<a id="p1-b8"></a>

## Bước 8. Labels và người được giao

**Mục tiêu.** CRUD label theo board; gắn/gỡ label cho card; giao/bỏ giao card cho thành viên.

**Làm theo thứ tự**

1. Card, phần schema và repository:
   - `cards.schema.ts`: thêm `cardLabelParamSchema` (`id`, `labelId`) và `cardAssigneeParamSchema` (`id`, `userId`), đặt ngay sau `idParamSchema`.
   - `cards.repository.ts`: sau `labelsOfCard` thêm `countLabels(cardId)`, `hasLabel(cardId, labelId)`, `attachLabel(cardId, labelId)` (chèn, trùng thì bỏ qua), `detachLabel(cardId, labelId)`; sau `assigneesOfCard` thêm `countAssignees(cardId)`, `hasAssignee(cardId, userId)`, `attachAssignee(cardId, userId)` (chèn, trùng thì bỏ qua), `detachAssignee(cardId, userId)`.
2. `cards.service.ts` (import thêm `ValidationError`, `boardsRepository`, `labelsRepository`), thêm sau `remove`:
   - `attachLabel(cardId, userId, labelId)`: `getAccessible(card)` → `labelsRepository.findById`; không có hoặc khác `board_id` của card → `NotFoundError` → `hasLabel` rồi thì trả luôn (idempotent) → `countLabels` ≥ `LIMITS.labelsPerCard` → `LimitExceededError` → `attachLabel`.
   - `detachLabel(cardId, userId, labelId)`: `getAccessible` → `detachLabel` (chưa gắn cũng không lỗi).
   - `assign(cardId, userId, assigneeId)`: `getAccessible` → `boardsRepository.findRole(card.board_id, assigneeId)` rỗng → `ValidationError` (422, chi tiết gắn vào `userId`) → `hasAssignee` rồi thì trả luôn → `countAssignees` ≥ `LIMITS.assigneesPerCard` → `LimitExceededError` → `attachAssignee`.
   - `unassign(cardId, userId, assigneeId)`: `getAccessible` → `detachAssignee`.
3. `cards.routes.ts` (thêm cuối file), đều `requireAuth` và trả **204** không body: `PUT /cards/:id/labels/:labelId`, `DELETE /cards/:id/labels/:labelId` (param đọc bằng `cardLabelParamSchema`), `PUT /cards/:id/assignees/:userId`, `DELETE /cards/:id/assignees/:userId` (param đọc bằng `cardAssigneeParamSchema`).
4. Module labels, phần còn lại:
   - `labels.schema.ts`: `idParamSchema`; `createLabelSchema` (`name`: trim, 1–30; `color`: `#RRGGBB`, mặc định `#64748B`); `updateLabelSchema` (cả hai tuỳ chọn, ít nhất một field); kiểu `CreateLabelInput`, `UpdateLabelInput`.
   - `labels.repository.ts`: thêm (ngay đầu object) `findById(id)`, `countByBoard(boardId)`, `create(boardId, name, color)`, `update(id, name, color)`, `remove(id)`.
   - `labels.service.ts`: hằng `PG_UNIQUE_VIOLATION`; hàm cấp module `getAccessible(labelId, userId)` (`findById` → 404 → `requireBoardMember(label.board_id)`) và `mapDuplicate(err)` (mã `23505` → `ConflictError`, lỗi khác ném lại nguyên vẹn). `labelsService`:
     - `list(boardId, userId)`: `requireBoardMember` → `listByBoard` → `toLabelDto`.
     - `create(boardId, userId, input)`: `requireBoardMember` → `countByBoard` ≥ `LIMITS.labelsPerBoard` → `LimitExceededError` → `create` → `toLabelDto` (lỗi của `create` đi qua `mapDuplicate`). Bước đếm không nằm trong transaction.
     - `update(id, userId, input)`: `getAccessible` → `update` với field gộp (`input.x ?? label.x`), không có dòng thì 404 → `toLabelDto` (lỗi đi qua `mapDuplicate`).
     - `remove(id, userId)`: `getAccessible` → `remove`.
   - `labels.routes.ts` (`labelsRouter`, đều `requireAuth`): `GET /boards/:id/labels` → 200; `POST /boards/:id/labels` → 201 (hai route này đọc param bằng `boardIdParamSchema` của module boards); `PATCH /labels/:id` → 200; `DELETE /labels/:id` → 204 (đọc param bằng `idParamSchema` của module labels).
5. `src/app.ts`: import `labelsRouter`, mount cùng các router khác ở `/api`.
6. `tests/assignees.test.ts` (2 test) và `tests/labels.test.ts` (6 test).

(Việc "bỏ assignee khi thành viên rời board" đã làm ở [bước 3](01-SETUP-BOARDS.md#p1-b3); bước này có test chứng minh nó chạy.)

**Khái niệm cần nắm**

- **Idempotent** (BR-12): làm một thao tác một lần hay nhiều lần đều ra cùng kết quả. Vì thế gắn label dùng **`PUT`** (đặt trạng thái "đã gắn"), không phải `POST` (tạo mới); gắn hai lần vẫn 204; gỡ thứ chưa gắn vẫn 204.
- **Cùng board (BR-7).** Label gắn vào card phải thuộc cùng board với card; nếu không thì **404** (từ góc nhìn của board này, label đó không tồn tại). Người được giao phải là thành viên của board: nếu không thì **422** `ValidationError` kèm thông báo rõ (dữ liệu hợp lệ về kiểu nhưng vi phạm luật nghiệp vụ).
- **Quyền với label:** mọi thành viên (không chỉ owner) đều tạo/sửa/xoá label được; người ngoài board → 404.
- **Xoá label** không xoá card: `card_labels` có `ON DELETE CASCADE` từ label, tự gỡ khỏi mọi card.

> **Kỹ thuật: idempotent bằng `INSERT ... ON CONFLICT DO NOTHING`**
> Bảng nối có PK ghép `(card_id, label_id)`. `INSERT ... ON CONFLICT DO NOTHING` nghĩa là "nếu cặp này đã có thì bỏ qua, không lỗi". Atomic ở DB nên không cần kiểm tra trước. Tuy vậy ta **vẫn kiểm tra trước** `hasLabel` (và `hasAssignee`) để quyết định có áp **giới hạn 10 label/card** (10 người/card) hay không: gắn lại cái đã có không được tính là "thêm".

> **Kỹ thuật: trùng tên label → 409 nhờ index**
> [Bước 1](01-SETUP-BOARDS.md#p1-b1) đã có index duy nhất `(board_id, lower(name))`. Service chỉ cần `try/catch` quanh `create`/`update`, đưa lỗi vào `mapDuplicate`: thấy mã `23505` thì ném `ConflictError`. Đổi tên label thành **đúng tên hiện tại của chính nó** vẫn hợp lệ: index không coi một dòng là trùng với chính nó.

**Cạm bẫy**

- Màu: validate `#RRGGBB` bằng regex; mặc định `#64748B`.
- Kiểm tra giới hạn label/board (20), label/card (10), assignee/card (10). Hai giới hạn theo card chỉ kiểm tra **sau** bước "đã gắn rồi thì trả luôn".
- Lúc `assign`: phải kiểm tra `assigneeId` là thành viên **của board chứa card** (`findRole(card.board_id, ...)`), không phải thành viên của một board bất kỳ.

**Tự kiểm tra (review)**

- [ ] Tạo `Bug` rồi `bug` cùng board → 409; board khác → được.
- [ ] Màu mặc định `#64748B`; màu sai → 422; đổi tên thành chính nó (kèm màu mới) → 200.
- [ ] Gắn label của board khác → 404.
- [ ] Gắn hai lần cùng label: hai lần 204, card chỉ có label đó một lần; gỡ thứ chưa gắn vẫn 204.
- [ ] Xoá label đang gắn ở 3 card: 3 card còn nguyên, không còn label.
- [ ] Label thứ 11 trên một card → 409 `LIMIT_EXCEEDED`.
- [ ] Giao card cho người ngoài board → 422; giao hai lần cùng người: hai lần 204, card chỉ có một assignee.
- [ ] Member tự rời board (204): không còn xem được board (404), các card vẫn còn nhưng không còn assignee là họ.
- [ ] `pnpm test`: 66 test.

---

<a id="p1-b9"></a>

## Bước 9. Checklist và tiến độ

**Mục tiêu.** Việc con trong card: tạo, đổi tên/tick, xoá; `progress`.

**Làm theo thứ tự**

1. `cards.schema.ts`: `itemIdParamSchema` (`itemId` UUID); `createChecklistItemSchema` (`title`, cùng luật với tiêu đề card: trim, 1–200); `updateChecklistItemSchema` (`title`, `isDone` tuỳ chọn, ít nhất một field); kiểu `CreateChecklistItemInput`, `UpdateChecklistItemInput`.
2. `cards.repository.ts` (sau `listItems`): `countItems(cardId)`, `createItem(cardId, title)`, `findItem(id)`, `updateItem(id, title, isDone)`, `removeItem(id)`.
3. `cards.service.ts`:
   - Hàm cấp module `getItemAccessible(itemId, userId)` (cuối file): `findItem` → không thấy thì `NotFoundError` → `getAccessible(item.card_id, userId)` → trả item.
   - `createItem(cardId, userId, input)`: `getAccessible` → `countItems` ≥ `LIMITS.checklistItemsPerCard` → `LimitExceededError` → `createItem` → `toItemDto`.
   - `updateItem(itemId, userId, input)`: `getItemAccessible` → `updateItem` với field gộp (`input.x ?? item.x`) → không có dòng thì 404 → `toItemDto`.
   - `removeItem(itemId, userId)`: `getItemAccessible` → `removeItem`.
4. `cards.routes.ts` (thêm cuối file), ba route `requireAuth`: `POST /cards/:id/checklist-items` → 201 (việc con vừa tạo, dạng `toItemDto`; param đọc bằng `idParamSchema`); `PATCH /checklist-items/:itemId` → 200; `DELETE /checklist-items/:itemId` → 204 (hai route này đọc param bằng `itemIdParamSchema`).
5. `tests/cascade.test.ts` (2 test: xoá card, xoá board) và `tests/checklist.test.ts` (2 test).

**Khái niệm cần nắm**

- **Chuỗi truy ngược quyền:** việc con → card → board → thành viên. Route chỉ có `itemId`, nên service đi ngược: lấy item, lấy card của item (`getAccessible` đã kiểm tra thành viên).
- **Tiến độ** `progress = { done, total, percent }` tính bằng `toProgress` đã có từ [bước 5](02-LISTS-CARDS.md#p1-b5): `percent = Math.round(done / total * 100)`, hoặc `null` khi `total = 0` (tránh chia cho 0).
- **Checklist độc lập với card (BR-11):** tick hết việc con **không** tự đổi `dueComplete` hay chuyển list. Đừng thêm "tính năng tiện" này.
- Việc con sắp theo `created_at` tăng dần (`listItems`); giới hạn 50.

**Cạm bẫy**

- `updateChecklistItemSchema` cho phép đổi `title` và/hoặc `isDone`, body rỗng → 422.
- Test xoá dây chuyền nên kiểm tra **trực tiếp bằng SQL** rằng dòng con không còn, không chỉ nhìn status code.

**Tự kiểm tra (review)**

- [ ] 3 việc con, 1 xong → `{done: 1, total: 3, percent: 33}`; chưa có việc nào → `null`.
- [ ] Tick hết: `percent` 100, `dueComplete` và `listId` của card không đổi.
- [ ] Xoá việc con → 204.
- [ ] Xoá card → checklist/label/assignee của nó biến mất; xoá board → list, card, label, checklist biến mất.
- [ ] `pnpm test`: 70 test.

---

<a id="p1-b10"></a>

## Bước 10. Lọc card

**Mục tiêu.** `GET /boards/:id/cards?assigneeId=me&labelId=a,b&due=overdue&q=login`.

**Làm theo thứ tự**

1. `cards.schema.ts`: `filterCardsSchema` (đọc từ `req.query`): `assigneeId` (`me` hoặc UUID), `labelId` (chuỗi phân tách dấu phẩy thành mảng 1–20 UUID), `due` (`overdue` | `today` | `upcoming` | `none`), `q` (trim, 1–100), đều tuỳ chọn; kiểu `FilterCardsInput`.
2. `cards.repository.ts`: kiểu `CardFilters` (`assigneeId`, `labelIds`, `due`, `q`, đều tuỳ chọn). Thay `listSummaries` của [bước 7](02-LISTS-CARDS.md#p1-b7) bằng `listSummaries(boardId, filters, today)`: cùng câu SELECT và `ORDER BY`, thêm `WHERE` động (bên dưới).
3. `boards.service.ts`: trong `get`, đổi chỗ gọi thành `listSummaries(boardId, {}, today)` (không lọc).
4. `cards.service.ts`: `search(boardId, userId, input)`: `requireBoardMember` → `today = todayUtc()` → `listSummaries` với `assigneeId` (`me` đổi thành `userId`), `labelIds` (từ `input.labelId`), `due`, `q` → mỗi dòng qua `toCardSummary`.
5. `cards.routes.ts`: route `GET /boards/:id/cards` → 200, mảng card tóm tắt (cùng dạng card trong [bước 7](02-LISTS-CARDS.md#p1-b7)); đặt ngay sau `POST /lists/:id/cards`, param đọc bằng `boardIdParamSchema`.
6. `tests/card-filter.test.ts` (1 test, nhiều khẳng định).

**Khái niệm cần nắm**

- Các bộ lọc kết hợp bằng **AND**; nhiều giá trị trong *cùng* một bộ lọc (`labelId=a,b`) kết hợp bằng **OR** (xem 7.3).
- `me` là bí danh của người đang gọi: service đổi thành ID thật **trước khi** gọi repository.
- `due`: `overdue`, `today`, `upcoming` là `due_date` lần lượt `<`, `=`, `>` hôm nay, đều kèm `NOT due_complete`; `none` là `due_date IS NULL`.

> **Kỹ thuật: dựng `WHERE` động mà vẫn chống SQL injection**
> - *Vấn đề:* số điều kiện thay đổi theo query; ghép chuỗi `'... WHERE title = ' + q` là mở cửa cho SQL injection.
> - *Cách làm:* giữ mảng `params` (bắt đầu bằng `boardId`) và mảng `where` (bắt đầu bằng điều kiện board), rồi lần lượt thêm điều kiện theo thứ tự `assigneeId` → `labelIds` → `due` → `q` (bộ lọc nào vắng thì bỏ qua). Hàm nhỏ `add(value)` đẩy giá trị vào `params` và trả về ký hiệu `$n` tương ứng để chèn vào mẩu SQL. Cuối cùng `where.join(" AND ")`. **Giá trị người dùng không bao giờ nằm trong chuỗi SQL**, chỉ có các mẩu SQL cố định do ta viết (và ký hiệu `$n`) được nối. Toán tử của `due` cũng tra từ một bảng cố định, không lấy từ người dùng.

> **Kỹ thuật: lọc quan hệ nhiều-nhiều bằng `EXISTS`**
> `WHERE EXISTS (SELECT 1 FROM card_labels l WHERE l.card_id = c.id AND l.label_id = ANY($2::uuid[]))`. Nếu `JOIN` thì card có 2 label khớp sẽ xuất hiện **hai lần** và cần `DISTINCT`. `EXISTS` chỉ hỏi "có tồn tại không", mỗi card tối đa một dòng. `= ANY(mảng)` là cách viết "thuộc danh sách" với một tham số mảng duy nhất, nên số label lọc bao nhiêu cũng vẫn là **một** `$n`. Lọc `assigneeId` cũng dùng `EXISTS` trên `card_assignees`.

> **Kỹ thuật: parse `labelId=a,b,c` bằng Zod**
> `z.string().transform((s) => s.split(",")).pipe(z.array(z.uuid()).min(1).max(20))`: tách chuỗi thành mảng, rồi kiểm tra từng phần tử là UUID. UUID sai → 422, đúng format nhưng không thuộc board → chỉ không khớp card nào (không lỗi).

> **Kỹ thuật: tìm chuỗi con an toàn (`ILIKE` + escape)**
> `q` được bọc `%...%`. Người dùng gõ `100%` thì `%` phải bị hiểu là ký tự thường: escape `%`, `_`, `\` thành `\%`, `\_`, `\\` trước khi bọc (dự án đã làm đúng như vậy ở `courses`). Test bằng `q=100%25` (URL encode của `%`).

**Cạm bẫy**

- Truyền `today` vào như **tham số** (`$n::date`) thay vì dùng `now()` trong SQL, để quy tắc "UTC" nằm ở một chỗ (`todayUtc()`) và test được.
- Sắp xếp kết quả y như board: JOIN `lists`, `ORDER BY` position của list, position của card, rồi `id`.

**Tự kiểm tra (review)**

- [ ] `assigneeId=me&due=overdue` chỉ trả card **của người gọi** và **quá hạn**.
- [ ] `labelId` nhiều giá trị là OR (một label thật + một UUID lạ vẫn ra card có label đó); đọc lại SQL: `EXISTS` nên card có hai label khớp **không bị trùng**.
- [ ] `q=late` trả đúng các card có chuỗi con `late` trong tiêu đề; `q=100%25` không bị hiểu thành wildcard.
- [ ] `due=none` chỉ ra card không có hạn; `due=upcoming` chỉ ra card hạn sau hôm nay, chưa xong.
- [ ] `due=whenever` → 422.
- [ ] Không chỗ nào nối giá trị người dùng vào chuỗi SQL.
- [ ] `pnpm test`: 71 test.

---

<a id="loi-hay-gap"></a>

# LỖI HAY GẶP (BƯỚC 8–10)

| Triệu chứng | Nguyên nhân thường gặp |
| --- | --- |
| Lỗi `could not determine data type of parameter $n` | Thiếu ép kiểu (`::date`, `::uuid[]`, `::float8[]`) ở tham số truyền vào SQL. |

---

# PHẦN 2. CODE ĐÁP ÁN (copy chạy được)

Mở phần này **sau khi** bạn tự làm xong bước tương ứng ở Phần 1. Cách đọc (tạo file, thay đoạn, thêm sau đoạn): xem [README → Cách đọc Phần 2](README.md#cach-doc-phan-2).

---

<a id="p2-b8"></a>

## Bước 8. Labels và người được giao

**Sửa file `src/modules/cards/cards.schema.ts`**

**Thay** đoạn bắt đầu bằng `export const idParamSchema = z.object({ id: z.uuid() });` bằng:

```ts
export const idParamSchema = z.object({ id: z.uuid() });
export const cardLabelParamSchema = z.object({ id: z.uuid(), labelId: z.uuid() });
export const cardAssigneeParamSchema = z.object({ id: z.uuid(), userId: z.uuid() });
```

**Sửa file `src/modules/cards/cards.repository.ts`**

Thêm ngay **sau** đoạn bắt đầu bằng `async labelsOfCard(cardId: string) {`:

```ts
  async countLabels(cardId: string): Promise<number> {
    const { rows } = await query<{ n: number }>(
      "SELECT count(*)::int AS n FROM card_labels WHERE card_id = $1",
      [cardId],
    );
    return rows[0]?.n ?? 0;
  },

  async hasLabel(cardId: string, labelId: string): Promise<boolean> {
    const { rows } = await query("SELECT 1 FROM card_labels WHERE card_id = $1 AND label_id = $2", [
      cardId,
      labelId,
    ]);
    return rows.length > 0;
  },

  /** ON CONFLICT DO NOTHING: gắn lần hai không lỗi, không trùng (idempotent, BR-12). */
  async attachLabel(cardId: string, labelId: string): Promise<void> {
    await query(
      "INSERT INTO card_labels(card_id, label_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [cardId, labelId],
    );
  },

  async detachLabel(cardId: string, labelId: string): Promise<void> {
    await query("DELETE FROM card_labels WHERE card_id = $1 AND label_id = $2", [cardId, labelId]);
  },
```

Thêm ngay **sau** đoạn bắt đầu bằng `async assigneesOfCard(cardId: string) {`:

```ts
  async countAssignees(cardId: string): Promise<number> {
    const { rows } = await query<{ n: number }>(
      "SELECT count(*)::int AS n FROM card_assignees WHERE card_id = $1",
      [cardId],
    );
    return rows[0]?.n ?? 0;
  },

  async hasAssignee(cardId: string, userId: string): Promise<boolean> {
    const { rows } = await query(
      "SELECT 1 FROM card_assignees WHERE card_id = $1 AND user_id = $2",
      [cardId, userId],
    );
    return rows.length > 0;
  },

  async attachAssignee(cardId: string, userId: string): Promise<void> {
    await query(
      "INSERT INTO card_assignees(card_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [cardId, userId],
    );
  },

  async detachAssignee(cardId: string, userId: string): Promise<void> {
    await query("DELETE FROM card_assignees WHERE card_id = $1 AND user_id = $2", [cardId, userId]);
  },
```

**Sửa file `src/modules/cards/cards.service.ts`**

**Thay** đoạn bắt đầu bằng `import { withTransaction } from "@/db/pool";` bằng:

```ts
import { withTransaction } from "@/db/pool";
import { LimitExceededError, NotFoundError, ValidationError } from "@/errors";
import { todayUtc } from "@/lib/dates";
import { LIMITS } from "@/lib/limits";
import { planInsert, positionAtEnd } from "@/lib/position";
import { requireBoardMember } from "@/modules/boards/board-access";
import { boardsRepository } from "@/modules/boards/boards.repository";
import { labelsRepository } from "@/modules/labels/labels.repository";
import { listsRepository } from "@/modules/lists/lists.repository";
import { isOverdue, toProgress } from "./cards.dto";
import { type CardRow, type ChecklistItemRow, cardsRepository } from "./cards.repository";
import type { CreateCardInput, MoveCardInput, UpdateCardInput } from "./cards.schema";
```

Thêm ngay **sau** đoạn bắt đầu bằng `async remove(id: string, userId: string) {`:

```ts
  // ---------- label ----------
  async attachLabel(cardId: string, userId: string, labelId: string) {
    const card = await getAccessible(cardId, userId);
    const label = await labelsRepository.findById(labelId);
    // BR-7: label phải thuộc cùng board với card.
    if (!label || label.board_id !== card.board_id) throw new NotFoundError("Label not found");
    if (await cardsRepository.hasLabel(cardId, labelId)) return; // idempotent
    if ((await cardsRepository.countLabels(cardId)) >= LIMITS.labelsPerCard) {
      throw new LimitExceededError(`A card has at most ${LIMITS.labelsPerCard} labels`);
    }
    await cardsRepository.attachLabel(cardId, labelId);
  },

  async detachLabel(cardId: string, userId: string, labelId: string) {
    await getAccessible(cardId, userId);
    await cardsRepository.detachLabel(cardId, labelId);
  },

  // ---------- assignee ----------
  async assign(cardId: string, userId: string, assigneeId: string) {
    const card = await getAccessible(cardId, userId);
    // BR-7: người được giao phải là thành viên của board.
    if (!(await boardsRepository.findRole(card.board_id, assigneeId))) {
      throw new ValidationError([
        { path: "userId", message: "User is not a member of this board" },
      ]);
    }
    if (await cardsRepository.hasAssignee(cardId, assigneeId)) return; // idempotent
    if ((await cardsRepository.countAssignees(cardId)) >= LIMITS.assigneesPerCard) {
      throw new LimitExceededError(`A card has at most ${LIMITS.assigneesPerCard} assignees`);
    }
    await cardsRepository.attachAssignee(cardId, assigneeId);
  },

  async unassign(cardId: string, userId: string, assigneeId: string) {
    await getAccessible(cardId, userId);
    await cardsRepository.detachAssignee(cardId, assigneeId);
  },
```

**Sửa file `src/modules/cards/cards.routes.ts`**

**Thay** đoạn bắt đầu bằng `import { Router } from "express";` bằng:

```ts
import { Router } from "express";
import { currentUser, requireAuth } from "@/middleware/auth";
import {
  cardAssigneeParamSchema,
  cardLabelParamSchema,
  createCardSchema,
  idParamSchema,
  moveCardSchema,
  updateCardSchema,
} from "./cards.schema";
import { cardsService } from "./cards.service";
```

Thêm vào **cuối file**:

```ts
// ---------- label gắn vào card ----------
cardsRouter.put("/cards/:id/labels/:labelId", requireAuth, async (req, res) => {
  const { id, labelId } = cardLabelParamSchema.parse(req.params);
  await cardsService.attachLabel(id, currentUser(req).id, labelId);
  res.status(204).end();
});

cardsRouter.delete("/cards/:id/labels/:labelId", requireAuth, async (req, res) => {
  const { id, labelId } = cardLabelParamSchema.parse(req.params);
  await cardsService.detachLabel(id, currentUser(req).id, labelId);
  res.status(204).end();
});

// ---------- người được giao ----------
cardsRouter.put("/cards/:id/assignees/:userId", requireAuth, async (req, res) => {
  const { id, userId } = cardAssigneeParamSchema.parse(req.params);
  await cardsService.assign(id, currentUser(req).id, userId);
  res.status(204).end();
});

cardsRouter.delete("/cards/:id/assignees/:userId", requireAuth, async (req, res) => {
  const { id, userId } = cardAssigneeParamSchema.parse(req.params);
  await cardsService.unassign(id, currentUser(req).id, userId);
  res.status(204).end();
});
```

**Tạo file `src/modules/labels/labels.schema.ts`**

```ts
import { z } from "zod";

export const idParamSchema = z.object({ id: z.uuid() });

const name = z.string().trim().min(1).max(30);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Must be a #RRGGBB hex color");

export const createLabelSchema = z.object({ name, color: color.default("#64748B") });
export const updateLabelSchema = z
  .object({ name: name.optional(), color: color.optional() })
  .refine((v) => Object.keys(v).length > 0, { message: "At least one field is required" });

export type CreateLabelInput = z.infer<typeof createLabelSchema>;
export type UpdateLabelInput = z.infer<typeof updateLabelSchema>;
```

**Sửa file `src/modules/labels/labels.repository.ts`**

Thêm ngay **sau** đoạn bắt đầu bằng `export const labelsRepository = {`:

```ts
  async findById(id: string): Promise<LabelRow | undefined> {
    const { rows } = await query<LabelRow>("SELECT * FROM labels WHERE id = $1", [id]);
    return rows[0];
  },

  async countByBoard(boardId: string): Promise<number> {
    const { rows } = await query<{ n: number }>(
      "SELECT count(*)::int AS n FROM labels WHERE board_id = $1",
      [boardId],
    );
    return rows[0]?.n ?? 0;
  },

  async create(boardId: string, name: string, color: string): Promise<LabelRow> {
    const { rows } = await query<LabelRow>(
      "INSERT INTO labels(board_id, name, color) VALUES ($1, $2, $3) RETURNING *",
      [boardId, name, color],
    );
    const row = rows[0];
    if (!row) throw new Error("Insert returned no row");
    return row;
  },

  async update(id: string, name: string, color: string): Promise<LabelRow | undefined> {
    const { rows } = await query<LabelRow>(
      "UPDATE labels SET name = $2, color = $3 WHERE id = $1 RETURNING *",
      [id, name, color],
    );
    return rows[0];
  },

  async remove(id: string): Promise<void> {
    await query("DELETE FROM labels WHERE id = $1", [id]); // card_labels tự xoá theo (cascade)
  },
```

**Tạo file `src/modules/labels/labels.service.ts`**

```ts
import { ConflictError, LimitExceededError, NotFoundError } from "@/errors";
import { LIMITS } from "@/lib/limits";
import { requireBoardMember } from "@/modules/boards/board-access";
import { toLabelDto } from "./labels.dto";
import { type LabelRow, labelsRepository } from "./labels.repository";
import type { CreateLabelInput, UpdateLabelInput } from "./labels.schema";

const PG_UNIQUE_VIOLATION = "23505";

async function getAccessible(labelId: string, userId: string): Promise<LabelRow> {
  const label = await labelsRepository.findById(labelId);
  if (!label) throw new NotFoundError("Label not found");
  await requireBoardMember(label.board_id, userId);
  return label;
}

/** Index UNIQUE (board_id, lower(name)) là người gác cổng thật; ta chỉ đổi lỗi của nó thành 409. */
function mapDuplicate(err: unknown): never {
  if ((err as { code?: string }).code === PG_UNIQUE_VIOLATION) {
    throw new ConflictError("A label with this name already exists in the board");
  }
  throw err;
}

export const labelsService = {
  async list(boardId: string, userId: string) {
    await requireBoardMember(boardId, userId);
    return (await labelsRepository.listByBoard(boardId)).map(toLabelDto);
  },

  async create(boardId: string, userId: string, input: CreateLabelInput) {
    await requireBoardMember(boardId, userId);
    if ((await labelsRepository.countByBoard(boardId)) >= LIMITS.labelsPerBoard) {
      throw new LimitExceededError(`A board has at most ${LIMITS.labelsPerBoard} labels`);
    }
    try {
      return toLabelDto(await labelsRepository.create(boardId, input.name, input.color));
    } catch (err) {
      mapDuplicate(err);
    }
  },

  async update(id: string, userId: string, input: UpdateLabelInput) {
    const label = await getAccessible(id, userId);
    try {
      // Đổi thành đúng tên hiện tại của chính nó vẫn được: index không coi là trùng với chính dòng này.
      const updated = await labelsRepository.update(
        id,
        input.name ?? label.name,
        input.color ?? label.color,
      );
      if (!updated) throw new NotFoundError("Label not found");
      return toLabelDto(updated);
    } catch (err) {
      mapDuplicate(err);
    }
  },

  async remove(id: string, userId: string) {
    await getAccessible(id, userId);
    await labelsRepository.remove(id);
  },
};
```

**Tạo file `src/modules/labels/labels.routes.ts`**

```ts
import { Router } from "express";
import { currentUser, requireAuth } from "@/middleware/auth";
import { boardIdParamSchema } from "@/modules/boards/boards.schema";
import { createLabelSchema, idParamSchema, updateLabelSchema } from "./labels.schema";
import { labelsService } from "./labels.service";

export const labelsRouter = Router();

labelsRouter.get("/boards/:id/labels", requireAuth, async (req, res) => {
  const { id } = boardIdParamSchema.parse(req.params);
  res.json(await labelsService.list(id, currentUser(req).id));
});

labelsRouter.post("/boards/:id/labels", requireAuth, async (req, res) => {
  const { id } = boardIdParamSchema.parse(req.params);
  const label = await labelsService.create(
    id,
    currentUser(req).id,
    createLabelSchema.parse(req.body),
  );
  res.status(201).json(label);
});

labelsRouter.patch("/labels/:id", requireAuth, async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await labelsService.update(id, currentUser(req).id, updateLabelSchema.parse(req.body)));
});

labelsRouter.delete("/labels/:id", requireAuth, async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  await labelsService.remove(id, currentUser(req).id);
  res.status(204).end();
});
```

**Sửa file `src/app.ts`**

**Thay** đoạn bắt đầu bằng `import { randomUUID } from "node:crypto";`, `export function createApp() {` bằng:

```ts
import { randomUUID } from "node:crypto";
import compression from "compression";
import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import swaggerUi from "swagger-ui-express";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { openapiSpec } from "./docs/openapi";
import { errorHandler, notFoundHandler } from "./middleware/error-handler";
import { metricsHandler, metricsMiddleware } from "./middleware/metrics";
import { authRouter } from "./modules/auth/auth.routes";
import { boardsRouter } from "./modules/boards/boards.routes";
import { cardsRouter } from "./modules/cards/cards.routes";
import { coursesRouter } from "./modules/courses/courses.routes";
import { healthRouter } from "./modules/health/health.routes";
import { labelsRouter } from "./modules/labels/labels.routes";
import { listsRouter } from "./modules/lists/lists.routes";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY); // số lớp reverse proxy phía trước (0 = không có)

  app.use(
    pinoHttp({
      logger,
      // Dùng lại X-Request-Id từ proxy nếu có, không thì tự sinh; trả lại cho client để dò log.
      genReqId: (req, res) => {
        const incoming = req.headers["x-request-id"];
        const id = typeof incoming === "string" && incoming ? incoming : randomUUID();
        res.setHeader("X-Request-Id", id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url === "/health" || req.url === "/metrics" },
    }),
  );
  app.use(metricsMiddleware);
  // Swagger UI needs inline scripts/styles, so it gets its own relaxed CSP below.
  app.use(
    "/docs",
    helmet({ contentSecurityPolicy: false }),
    swaggerUi.serve,
    swaggerUi.setup(openapiSpec),
  );
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN === "*" ? true : env.CORS_ORIGIN.split(",") }));
  app.use(compression());
  app.use(express.json({ limit: "100kb" }));

  app.use(healthRouter);
  app.get("/metrics", metricsHandler); // Prometheus; chỉ nên mở trong mạng nội bộ
  app.use(
    "/api",
    rateLimit({
      windowMs: 60_000,
      limit: env.RATE_LIMIT_MAX,
      standardHeaders: "draft-7",
      legacyHeaders: false,
    }),
  );
  app.use("/api/auth", authRouter);
  app.use("/api/courses", coursesRouter);
  // Task board: mỗi router khai báo đường dẫn đầy đủ (vd /boards/:id/lists), nên cùng mount ở /api.
  app.use("/api", boardsRouter, listsRouter, cardsRouter, labelsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
```

**Tạo file `tests/assignees.test.ts`**

```ts
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "@/db/migrate";
import { closePool } from "@/db/pool";
import { addMember, app, bearer, boardWithLists, createCard, registerUser } from "./helpers";

beforeAll(migrate);
afterAll(closePool);

describe("assignees", () => {
  it("giao card cho người ngoài board -> 422; idempotent khi giao hai lần", async () => {
    const an = await registerUser();
    const binh = await registerUser();
    const outsider = await registerUser();
    const { boardId, todo } = await boardWithLists(an);
    await addMember(an, boardId, binh);
    const card = await createCard(an, todo);
    const bad = await request(app)
      .put(`/api/cards/${card.id}/assignees/${outsider.id}`)
      .set(bearer(an));
    expect(bad.status).toBe(422);
    const first = await request(app)
      .put(`/api/cards/${card.id}/assignees/${binh.id}`)
      .set(bearer(an));
    const second = await request(app)
      .put(`/api/cards/${card.id}/assignees/${binh.id}`)
      .set(bearer(an));
    expect([first.status, second.status]).toEqual([204, 204]);
    const detail = await request(app).get(`/api/cards/${card.id}`).set(bearer(an));
    expect(detail.body.assignees).toHaveLength(1);
  });

  it("member tự rời: mất quyền xem, bị bỏ giao ở mọi card, card vẫn còn", async () => {
    const an = await registerUser();
    const binh = await registerUser();
    const { boardId, todo } = await boardWithLists(an);
    await addMember(an, boardId, binh);
    const card = await createCard(an, todo, "Việc của Binh");
    await request(app).put(`/api/cards/${card.id}/assignees/${binh.id}`).set(bearer(binh));

    const leave = await request(app)
      .delete(`/api/boards/${boardId}/members/${binh.id}`)
      .set(bearer(binh));
    expect(leave.status).toBe(204);

    const after = await request(app).get(`/api/boards/${boardId}`).set(bearer(binh));
    expect(after.status).toBe(404);
    const detail = await request(app).get(`/api/cards/${card.id}`).set(bearer(an));
    expect(detail.status).toBe(200);
    expect(detail.body.assignees).toEqual([]);
  });
});
```

**Tạo file `tests/labels.test.ts`**

```ts
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "@/db/migrate";
import { closePool } from "@/db/pool";
import { app, bearer, boardWithLists, createCard, makeLabel, registerUser } from "./helpers";

beforeAll(migrate);
afterAll(closePool);

describe("labels", () => {
  it("trùng tên không phân biệt hoa thường -> 409; board khác thì được", async () => {
    const an = await registerUser();
    const a = await boardWithLists(an);
    const b = await boardWithLists(an);
    expect((await makeLabel(an, a.boardId, "Bug")).status).toBe(201);
    expect((await makeLabel(an, a.boardId, "bug")).status).toBe(409);
    expect((await makeLabel(an, b.boardId, "bug")).status).toBe(201);
  });

  it("mặc định màu #64748B; màu sai -> 422; đổi tên thành chính nó thì được", async () => {
    const an = await registerUser();
    const { boardId } = await boardWithLists(an);
    const created = await makeLabel(an, boardId, "Bug");
    expect(created.body.color).toBe("#64748B");
    const badColor = await request(app)
      .patch(`/api/labels/${created.body.id}`)
      .set(bearer(an))
      .send({ color: "red" });
    expect(badColor.status).toBe(422);
    const same = await request(app)
      .patch(`/api/labels/${created.body.id}`)
      .set(bearer(an))
      .send({ name: "Bug", color: "#B3372E" });
    expect(same.status).toBe(200);
    expect(same.body.color).toBe("#B3372E");
  });

  it("gắn label của board khác -> 404", async () => {
    const an = await registerUser();
    const a = await boardWithLists(an);
    const b = await boardWithLists(an);
    const card = await createCard(an, a.todo);
    const foreign = await makeLabel(an, b.boardId, "other");
    const res = await request(app)
      .put(`/api/cards/${card.id}/labels/${foreign.body.id}`)
      .set(bearer(an));
    expect(res.status).toBe(404);
  });

  it("gắn hai lần: cả hai 204, card chỉ có label một lần; gỡ thứ chưa gắn vẫn 204", async () => {
    const an = await registerUser();
    const { boardId, todo } = await boardWithLists(an);
    const card = await createCard(an, todo);
    const label = await makeLabel(an, boardId, "bug");
    const url = `/api/cards/${card.id}/labels/${label.body.id}`;
    const first = await request(app).put(url).set(bearer(an));
    const second = await request(app).put(url).set(bearer(an));
    expect([first.status, second.status]).toEqual([204, 204]);
    const detail = await request(app).get(`/api/cards/${card.id}`).set(bearer(an));
    expect(detail.body.labels).toHaveLength(1);
    await request(app).delete(url).set(bearer(an));
    const again = await request(app).delete(url).set(bearer(an));
    expect(again.status).toBe(204);
  });

  it("xoá label đang dùng ở 3 card: card còn, label biến mất", async () => {
    const an = await registerUser();
    const { boardId, todo } = await boardWithLists(an);
    const label = await makeLabel(an, boardId, "bug");
    const cards = [];
    for (let i = 0; i < 3; i++) {
      const card = await createCard(an, todo, `c${i}`);
      await request(app).put(`/api/cards/${card.id}/labels/${label.body.id}`).set(bearer(an));
      cards.push(card);
    }
    const del = await request(app).delete(`/api/labels/${label.body.id}`).set(bearer(an));
    expect(del.status).toBe(204);
    for (const card of cards) {
      const detail = await request(app).get(`/api/cards/${card.id}`).set(bearer(an));
      expect(detail.status).toBe(200);
      expect(detail.body.labels).toEqual([]);
    }
  });

  it("giới hạn 10 label mỗi card -> 409 LIMIT_EXCEEDED", async () => {
    const an = await registerUser();
    const { boardId, todo } = await boardWithLists(an);
    const card = await createCard(an, todo);
    for (let i = 0; i < 10; i++) {
      const label = await makeLabel(an, boardId, `l${i}`);
      await request(app).put(`/api/cards/${card.id}/labels/${label.body.id}`).set(bearer(an));
    }
    const extra = await makeLabel(an, boardId, "l10");
    const res = await request(app)
      .put(`/api/cards/${card.id}/labels/${extra.body.id}`)
      .set(bearer(an));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("LIMIT_EXCEEDED");
  });
});
```

**Chạy kiểm tra:** bản đáp án 66 test.

---

<a id="p2-b9"></a>

## Bước 9. Checklist và tiến độ

**Sửa file `src/modules/cards/cards.schema.ts`**

**Thay** đoạn bắt đầu bằng `export const idParamSchema = z.object({ id: z.uuid() });` bằng:

```ts
export const idParamSchema = z.object({ id: z.uuid() });
export const cardLabelParamSchema = z.object({ id: z.uuid(), labelId: z.uuid() });
export const cardAssigneeParamSchema = z.object({ id: z.uuid(), userId: z.uuid() });
export const itemIdParamSchema = z.object({ itemId: z.uuid() });
```

**Thay** đoạn bắt đầu bằng `export type CreateCardInput = z.infer<typeof createCardSchema>;` bằng:

```ts
export const createChecklistItemSchema = z.object({ title });
export const updateChecklistItemSchema = z
  .object({ title: title.optional(), isDone: z.boolean().optional() })
  .refine((v) => Object.keys(v).length > 0, { message: "At least one field is required" });

export type CreateCardInput = z.infer<typeof createCardSchema>;
export type UpdateCardInput = z.infer<typeof updateCardSchema>;
export type MoveCardInput = z.infer<typeof moveCardSchema>;
export type CreateChecklistItemInput = z.infer<typeof createChecklistItemSchema>;
export type UpdateChecklistItemInput = z.infer<typeof updateChecklistItemSchema>;
```

**Sửa file `src/modules/cards/cards.repository.ts`**

Thêm ngay **sau** đoạn bắt đầu bằng `async listItems(cardId: string): Promise<ChecklistItemRow[]> {`:

```ts
  async countItems(cardId: string): Promise<number> {
    const { rows } = await query<{ n: number }>(
      "SELECT count(*)::int AS n FROM checklist_items WHERE card_id = $1",
      [cardId],
    );
    return rows[0]?.n ?? 0;
  },

  async createItem(cardId: string, title: string): Promise<ChecklistItemRow> {
    const { rows } = await query<ChecklistItemRow>(
      "INSERT INTO checklist_items(card_id, title) VALUES ($1, $2) RETURNING *",
      [cardId, title],
    );
    const row = rows[0];
    if (!row) throw new Error("Insert returned no row");
    return row;
  },

  async findItem(id: string): Promise<ChecklistItemRow | undefined> {
    const { rows } = await query<ChecklistItemRow>("SELECT * FROM checklist_items WHERE id = $1", [
      id,
    ]);
    return rows[0];
  },

  async updateItem(id: string, title: string, isDone: boolean) {
    const { rows } = await query<ChecklistItemRow>(
      "UPDATE checklist_items SET title = $2, is_done = $3 WHERE id = $1 RETURNING *",
      [id, title, isDone],
    );
    return rows[0];
  },

  async removeItem(id: string): Promise<void> {
    await query("DELETE FROM checklist_items WHERE id = $1", [id]);
  },
```

**Sửa file `src/modules/cards/cards.service.ts`**

**Thay** đoạn bắt đầu bằng `import { withTransaction } from "@/db/pool";` bằng:

```ts
import { withTransaction } from "@/db/pool";
import { LimitExceededError, NotFoundError, ValidationError } from "@/errors";
import { todayUtc } from "@/lib/dates";
import { LIMITS } from "@/lib/limits";
import { planInsert, positionAtEnd } from "@/lib/position";
import { requireBoardMember } from "@/modules/boards/board-access";
import { boardsRepository } from "@/modules/boards/boards.repository";
import { labelsRepository } from "@/modules/labels/labels.repository";
import { listsRepository } from "@/modules/lists/lists.repository";
import { isOverdue, toProgress } from "./cards.dto";
import { type CardRow, type ChecklistItemRow, cardsRepository } from "./cards.repository";
import type {
  CreateCardInput,
  CreateChecklistItemInput,
  MoveCardInput,
  UpdateCardInput,
  UpdateChecklistItemInput,
} from "./cards.schema";
```

Thêm ngay **sau** đoạn bắt đầu bằng `async unassign(cardId: string, userId: string, assigneeId: string) {`:

```ts
  // ---------- checklist ----------
  async createItem(cardId: string, userId: string, input: CreateChecklistItemInput) {
    await getAccessible(cardId, userId);
    if ((await cardsRepository.countItems(cardId)) >= LIMITS.checklistItemsPerCard) {
      throw new LimitExceededError(`A card has at most ${LIMITS.checklistItemsPerCard} items`);
    }
    return toItemDto(await cardsRepository.createItem(cardId, input.title));
  },

  async updateItem(itemId: string, userId: string, input: UpdateChecklistItemInput) {
    const item = await getItemAccessible(itemId, userId);
    const updated = await cardsRepository.updateItem(
      itemId,
      input.title ?? item.title,
      input.isDone ?? item.is_done,
    );
    if (!updated) throw new NotFoundError("Checklist item not found");
    return toItemDto(updated);
  },

  async removeItem(itemId: string, userId: string) {
    await getItemAccessible(itemId, userId);
    await cardsRepository.removeItem(itemId);
  },
```

Thêm vào **cuối file**:

```ts
/** Việc con -> card -> board -> kiểm tra quyền. */
async function getItemAccessible(itemId: string, userId: string): Promise<ChecklistItemRow> {
  const item = await cardsRepository.findItem(itemId);
  if (!item) throw new NotFoundError("Checklist item not found");
  await getAccessible(item.card_id, userId);
  return item;
}
```

**Sửa file `src/modules/cards/cards.routes.ts`**

**Thay** đoạn bắt đầu bằng `import { Router } from "express";` bằng:

```ts
import { Router } from "express";
import { currentUser, requireAuth } from "@/middleware/auth";
import {
  cardAssigneeParamSchema,
  cardLabelParamSchema,
  createCardSchema,
  createChecklistItemSchema,
  idParamSchema,
  itemIdParamSchema,
  moveCardSchema,
  updateCardSchema,
  updateChecklistItemSchema,
} from "./cards.schema";
import { cardsService } from "./cards.service";
```

Thêm vào **cuối file**:

```ts
// ---------- checklist ----------
cardsRouter.post("/cards/:id/checklist-items", requireAuth, async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  const item = await cardsService.createItem(
    id,
    currentUser(req).id,
    createChecklistItemSchema.parse(req.body),
  );
  res.status(201).json(item);
});

cardsRouter.patch("/checklist-items/:itemId", requireAuth, async (req, res) => {
  const { itemId } = itemIdParamSchema.parse(req.params);
  res.json(
    await cardsService.updateItem(
      itemId,
      currentUser(req).id,
      updateChecklistItemSchema.parse(req.body),
    ),
  );
});

cardsRouter.delete("/checklist-items/:itemId", requireAuth, async (req, res) => {
  const { itemId } = itemIdParamSchema.parse(req.params);
  await cardsService.removeItem(itemId, currentUser(req).id);
  res.status(204).end();
});
```

**Tạo file `tests/cascade.test.ts`**

```ts
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "@/db/migrate";
import { closePool, pool } from "@/db/pool";
import { app, bearer, boardWithLists, createCard, registerUser } from "./helpers";

beforeAll(migrate);
afterAll(closePool);

describe("cascade delete", () => {
  it("xoá card: checklist, label, assignee của nó biến mất", async () => {
    const an = await registerUser();
    const { boardId, todo } = await boardWithLists(an);
    const card = await createCard(an, todo);
    const label = await request(app)
      .post(`/api/boards/${boardId}/labels`)
      .set(bearer(an))
      .send({ name: "x" });
    await request(app).put(`/api/cards/${card.id}/labels/${label.body.id}`).set(bearer(an));
    await request(app).put(`/api/cards/${card.id}/assignees/${an.id}`).set(bearer(an));
    await request(app)
      .post(`/api/cards/${card.id}/checklist-items`)
      .set(bearer(an))
      .send({ title: "i" });

    const del = await request(app).delete(`/api/cards/${card.id}`).set(bearer(an));
    expect(del.status).toBe(204);
    for (const table of ["checklist_items", "card_labels", "card_assignees"]) {
      const { rows } = await pool.query(`SELECT 1 FROM ${table} WHERE card_id = $1`, [card.id]);
      expect(rows).toHaveLength(0);
    }
  });

  it("xoá board: list, card, label, checklist biến mất", async () => {
    const an = await registerUser();
    const { boardId, todo } = await boardWithLists(an);
    const card = await createCard(an, todo);
    await request(app)
      .post(`/api/cards/${card.id}/checklist-items`)
      .set(bearer(an))
      .send({ title: "việc con" });
    await request(app).post(`/api/boards/${boardId}/labels`).set(bearer(an)).send({ name: "bug" });

    const del = await request(app).delete(`/api/boards/${boardId}`).set(bearer(an));
    expect(del.status).toBe(204);
    for (const [table, col] of [
      ["lists", "board_id"],
      ["cards", "board_id"],
      ["labels", "board_id"],
      ["checklist_items", "card_id"],
    ] as const) {
      const key = col === "card_id" ? card.id : boardId;
      const { rows } = await pool.query(`SELECT 1 FROM ${table} WHERE ${col} = $1`, [key]);
      expect(rows).toHaveLength(0);
    }
  });
});
```

**Tạo file `tests/checklist.test.ts`**

```ts
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "@/db/migrate";
import { closePool } from "@/db/pool";
import { app, bearer, boardWithLists, createCard, dayOffset, registerUser } from "./helpers";

beforeAll(migrate);
afterAll(closePool);

describe("checklist", () => {
  it("progress đúng và tick hết không đổi dueComplete hay list", async () => {
    const an = await registerUser();
    const { todo } = await boardWithLists(an);
    const card = await createCard(an, todo, "C", { dueDate: dayOffset(3) });
    const ids: string[] = [];
    for (const title of ["a", "b", "c"]) {
      const res = await request(app)
        .post(`/api/cards/${card.id}/checklist-items`)
        .set(bearer(an))
        .send({ title });
      expect(res.status).toBe(201);
      ids.push(res.body.id);
    }
    await request(app)
      .patch(`/api/checklist-items/${ids[0]}`)
      .set(bearer(an))
      .send({ isDone: true });
    let detail = await request(app).get(`/api/cards/${card.id}`).set(bearer(an));
    expect(detail.body.progress).toEqual({ done: 1, total: 3, percent: 33 });

    for (const id of ids) {
      await request(app).patch(`/api/checklist-items/${id}`).set(bearer(an)).send({ isDone: true });
    }
    detail = await request(app).get(`/api/cards/${card.id}`).set(bearer(an));
    expect(detail.body.progress.percent).toBe(100);
    expect(detail.body.dueComplete).toBe(false);
    expect(detail.body.listId).toBe(todo);
  });

  it("card chưa có việc con: progress là null; xoá việc con", async () => {
    const an = await registerUser();
    const { todo } = await boardWithLists(an);
    const card = await createCard(an, todo);
    const detail = await request(app).get(`/api/cards/${card.id}`).set(bearer(an));
    expect(detail.body.progress).toBeNull();
    const item = await request(app)
      .post(`/api/cards/${card.id}/checklist-items`)
      .set(bearer(an))
      .send({ title: "x" });
    const del = await request(app).delete(`/api/checklist-items/${item.body.id}`).set(bearer(an));
    expect(del.status).toBe(204);
  });
});
```

**Chạy kiểm tra:** bản đáp án 70 test.

---

<a id="p2-b10"></a>

## Bước 10. Lọc card

**Sửa file `src/modules/boards/boards.service.ts`**

**Thay** đoạn bắt đầu bằng `/** Mở cả bảng bằng số truy vấn CỐ ĐỊNH, không N+1 (mục 5.5, NFR-3). */` bằng:

```ts
  /** Mở cả bảng bằng số truy vấn CỐ ĐỊNH, không N+1 (mục 5.5, NFR-3). */
  async get(boardId: string, userId: string) {
    const role = await requireBoardMember(boardId, userId);
    const today = todayUtc();
    const [board, members, labels, lists, cards] = await Promise.all([
      boardsRepository.findById(boardId),
      boardsRepository.listMembers(boardId),
      labelsRepository.listByBoard(boardId),
      listsRepository.listByBoard(boardId),
      cardsRepository.listSummaries(boardId, {}, today),
    ]);
    if (!board) throw new NotFoundError("Board not found");

    // Gom card theo list bằng Map: một lượt duyệt, không truy vấn thêm.
    const cardsByList = new Map<string, ReturnType<typeof toCardSummary>[]>();
    for (const card of cards) {
      const bucket = cardsByList.get(card.list_id) ?? [];
      bucket.push(toCardSummary(card, today));
      cardsByList.set(card.list_id, bucket);
    }
    return {
      ...toBoardDto(board),
      role,
      members: members.map((m) => ({
        userId: m.user_id,
        name: m.name,
        email: m.email,
        role: m.role,
      })),
      labels: labels.map(toLabelDto),
      lists: lists.map((l) => ({
        id: l.id,
        title: l.title,
        position: l.position,
        cards: cardsByList.get(l.id) ?? [],
      })),
    };
  },
```

**Sửa file `src/modules/cards/cards.schema.ts`**

**Thay** đoạn bắt đầu bằng `export type CreateCardInput = z.infer<typeof createCardSchema>;` bằng:

```ts
export const filterCardsSchema = z.object({
  assigneeId: z.union([z.literal("me"), z.uuid()]).optional(),
  // "id1,id2" -> ["id1","id2"], rồi kiểm tra từng phần tử là UUID.
  labelId: z
    .string()
    .transform((s) => s.split(","))
    .pipe(z.array(z.uuid()).min(1).max(20))
    .optional(),
  due: z.enum(["overdue", "today", "upcoming", "none"]).optional(),
  q: z.string().trim().min(1).max(100).optional(),
});

export type CreateCardInput = z.infer<typeof createCardSchema>;
export type UpdateCardInput = z.infer<typeof updateCardSchema>;
export type MoveCardInput = z.infer<typeof moveCardSchema>;
export type CreateChecklistItemInput = z.infer<typeof createChecklistItemSchema>;
export type UpdateChecklistItemInput = z.infer<typeof updateChecklistItemSchema>;
export type FilterCardsInput = z.infer<typeof filterCardsSchema>;
```

**Sửa file `src/modules/cards/cards.repository.ts`**

Thêm ngay **sau** đoạn bắt đầu bằng `export interface ChecklistItemRow {`:

```ts
export interface CardFilters {
  assigneeId?: string;
  labelIds?: string[];
  due?: "overdue" | "today" | "upcoming" | "none";
  q?: string;
}
```

**Thay** đoạn bắt đầu bằng `// ---------- tóm tắt nhiều card (xem cả board) ----------` bằng:

```ts
  // ---------- tóm tắt nhiều card (xem cả board + lọc) ----------
  /**
   * MỘT câu SQL cho mọi card của board, kèm label/assignee/tiến độ bằng subquery.
   * Số truy vấn không phụ thuộc số card => không N+1 (NFR-3).
   * Mọi giá trị người dùng đi qua tham số $n; chỉ có phần điều kiện (cố định) được nối chuỗi.
   */
  async listSummaries(
    boardId: string,
    filters: CardFilters,
    today: string,
  ): Promise<CardSummaryRow[]> {
    const params: unknown[] = [boardId];
    const where: string[] = ["c.board_id = $1"];
    const add = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };

    if (filters.assigneeId) {
      const p = add(filters.assigneeId);
      where.push(
        `EXISTS (SELECT 1 FROM card_assignees a WHERE a.card_id = c.id AND a.user_id = ${p})`,
      );
    }
    if (filters.labelIds) {
      const p = add(filters.labelIds);
      where.push(
        `EXISTS (SELECT 1 FROM card_labels l WHERE l.card_id = c.id AND l.label_id = ANY(${p}::uuid[]))`,
      );
    }
    if (filters.due === "none") {
      where.push("c.due_date IS NULL");
    } else if (filters.due) {
      const op = { overdue: "<", today: "=", upcoming: ">" }[filters.due];
      where.push(`c.due_date ${op} ${add(today)}::date AND NOT c.due_complete`);
    }
    if (filters.q) {
      // Escape % _ \ để người dùng gõ ký tự đó vẫn được hiểu là chữ thường.
      where.push(`c.title ILIKE ${add(`%${filters.q.replace(/[%_\\]/g, "\\$&")}%`)}`);
    }

    const { rows } = await query<CardSummaryRow>(
      `SELECT c.id, c.list_id, c.title, c.position, c.due_date, c.due_complete,
         ARRAY(SELECT cl.label_id FROM card_labels cl WHERE cl.card_id = c.id
               ORDER BY cl.label_id) AS label_ids,
         ARRAY(SELECT ca.user_id FROM card_assignees ca WHERE ca.card_id = c.id
               ORDER BY ca.user_id) AS assignee_ids,
         (SELECT count(*)::int FROM checklist_items i
           WHERE i.card_id = c.id AND i.is_done) AS checklist_done,
         (SELECT count(*)::int FROM checklist_items i WHERE i.card_id = c.id) AS checklist_total
       FROM cards c JOIN lists ls ON ls.id = c.list_id
       WHERE ${where.join(" AND ")}
       ORDER BY ls.position, c.position, c.id`,
      params,
    );
    return rows;
  },
```

**Sửa file `src/modules/cards/cards.service.ts`**

**Thay** đoạn bắt đầu bằng `import { withTransaction } from "@/db/pool";` bằng:

```ts
import { withTransaction } from "@/db/pool";
import { LimitExceededError, NotFoundError, ValidationError } from "@/errors";
import { todayUtc } from "@/lib/dates";
import { LIMITS } from "@/lib/limits";
import { planInsert, positionAtEnd } from "@/lib/position";
import { requireBoardMember } from "@/modules/boards/board-access";
import { boardsRepository } from "@/modules/boards/boards.repository";
import { labelsRepository } from "@/modules/labels/labels.repository";
import { listsRepository } from "@/modules/lists/lists.repository";
import { isOverdue, toCardSummary, toProgress } from "./cards.dto";
import { type CardRow, type ChecklistItemRow, cardsRepository } from "./cards.repository";
import type {
  CreateCardInput,
  CreateChecklistItemInput,
  FilterCardsInput,
  MoveCardInput,
  UpdateCardInput,
  UpdateChecklistItemInput,
} from "./cards.schema";
```

Thêm ngay **sau** đoạn bắt đầu bằng `async remove(id: string, userId: string) {`:

```ts
  /** Lọc card trong board (CARD-6, mục 7.3). */
  async search(boardId: string, userId: string, input: FilterCardsInput) {
    await requireBoardMember(boardId, userId);
    const today = todayUtc();
    const rows = await cardsRepository.listSummaries(
      boardId,
      {
        assigneeId: input.assigneeId === "me" ? userId : input.assigneeId,
        labelIds: input.labelId,
        due: input.due,
        q: input.q,
      },
      today,
    );
    return rows.map((r) => toCardSummary(r, today));
  },
```

**Sửa file `src/modules/cards/cards.routes.ts`**

**Thay** đoạn bắt đầu bằng `import { Router } from "express";` bằng:

```ts
import { Router } from "express";
import { currentUser, requireAuth } from "@/middleware/auth";
import { boardIdParamSchema } from "@/modules/boards/boards.schema";
import {
  cardAssigneeParamSchema,
  cardLabelParamSchema,
  createCardSchema,
  createChecklistItemSchema,
  filterCardsSchema,
  idParamSchema,
  itemIdParamSchema,
  moveCardSchema,
  updateCardSchema,
  updateChecklistItemSchema,
} from "./cards.schema";
import { cardsService } from "./cards.service";
```

Thêm ngay **sau** đoạn bắt đầu bằng `cardsRouter.post("/lists/:id/cards", requireAuth, async (req, res) => {`:

```ts
cardsRouter.get("/boards/:id/cards", requireAuth, async (req, res) => {
  const { id } = boardIdParamSchema.parse(req.params);
  res.json(await cardsService.search(id, currentUser(req).id, filterCardsSchema.parse(req.query)));
});
```

**Tạo file `tests/card-filter.test.ts`**

```ts
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "@/db/migrate";
import { closePool } from "@/db/pool";
import {
  addMember,
  app,
  bearer,
  boardWithLists,
  createCard,
  dayOffset,
  registerUser,
} from "./helpers";

beforeAll(migrate);
afterAll(closePool);

describe("card filter", () => {
  it("lọc: assigneeId=me & due=overdue, labelId, q, due=none", async () => {
    const an = await registerUser();
    const binh = await registerUser();
    const { boardId, todo } = await boardWithLists(an);
    await addMember(an, boardId, binh);

    const mineLate = await createCard(an, todo, "Mine late", { dueDate: dayOffset(-2) });
    const mineOk = await createCard(an, todo, "Mine ok 100%", { dueDate: dayOffset(5) });
    const theirsLate = await createCard(an, todo, "Theirs late", { dueDate: dayOffset(-2) });
    const noDue = await createCard(an, todo, "No due");
    for (const c of [mineLate, mineOk]) {
      await request(app).put(`/api/cards/${c.id}/assignees/${an.id}`).set(bearer(an));
    }
    await request(app).put(`/api/cards/${theirsLate.id}/assignees/${binh.id}`).set(bearer(an));
    const label = await request(app)
      .post(`/api/boards/${boardId}/labels`)
      .set(bearer(an))
      .send({ name: "bug" });
    await request(app).put(`/api/cards/${noDue.id}/labels/${label.body.id}`).set(bearer(an));

    const names = async (qs: string) => {
      const res = await request(app).get(`/api/boards/${boardId}/cards?${qs}`).set(bearer(an));
      expect(res.status).toBe(200);
      return res.body.map((c: { title: string }) => c.title);
    };
    expect(await names("assigneeId=me&due=overdue")).toEqual(["Mine late"]);
    expect(await names(`labelId=${label.body.id},${crypto.randomUUID()}`)).toEqual(["No due"]);
    expect(await names("q=late")).toEqual(["Mine late", "Theirs late"]);
    expect(await names("q=100%25")).toEqual(["Mine ok 100%"]); // % được escape, không phải wildcard
    expect(await names("due=none")).toEqual(["No due"]);
    expect(await names("due=upcoming")).toEqual(["Mine ok 100%"]);

    const bad = await request(app).get(`/api/boards/${boardId}/cards?due=whenever`).set(bearer(an));
    expect(bad.status).toBe(422);
  });
});
```

**Điểm cần để ý khi đối chiếu**

- Hàm `add(value)` trong `listSummaries`: đẩy giá trị vào `params` và trả về `$n`. Đây là toàn bộ cơ chế chống SQL injection.
- `op` tra từ bảng `{ overdue: "<", today: "=", upcoming: ">" }` là mẩu SQL cố định do ta viết, **không** lấy từ người dùng (giá trị `due` đã được Zod giới hạn trong 4 chuỗi).

**Chạy kiểm tra:** bản đáp án 71 test.

---

[← 02: Lists, cards, kéo thả](02-LISTS-CARDS.md) · [04: Test tích hợp, CI, OpenAPI →](04-TEST-CI-OPENAPI.md)
