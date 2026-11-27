# Task Board 2/4 — Lists, cards, kéo thả, xem cả board

[← 01: Chuẩn bị, boards](01-SETUP-BOARDS.md) · **02** · [03: Labels, checklist, lọc →](03-LABELS-CHECKLIST-FILTER.md)

File này dựng phần thân của bảng: list và card (có giới hạn, chống race bằng khoá dòng), thuật toán kéo thả bằng position số thực, và endpoint mở cả bảng với số truy vấn cố định. Cần làm xong [01](01-SETUP-BOARDS.md) trước.

| Bước | Nội dung | Hướng dẫn | Đáp án |
| --- | --- | --- | --- |
| 4 | Lists | [P1](#p1-b4) | [P2](#p2-b4) |
| 5 | Cards cơ bản | [P1](#p1-b5) | [P2](#p2-b5) |
| 6 | Kéo thả (phần khó nhất) | [P1](#p1-b6) | [P2](#p2-b6) |
| 7 | Xem cả board trong một lần gọi | [P1](#p1-b7) | [P2](#p2-b7) |
| | Lỗi hay gặp | [Xem](#loi-hay-gap) | |

---

# PHẦN 1. HƯỚNG DẪN TỰ LÀM (không code)

Mỗi bước gồm: **Mục tiêu** → **Làm theo thứ tự** → **Khái niệm** → **Kỹ thuật/thuật toán** (hộp riêng) → **Cạm bẫy** → **Tự kiểm tra** (checklist review).

---

<a id="p1-b4"></a>

## Bước 4. Lists

**Mục tiêu.** Tạo, đổi tên, xoá list; list mới nằm cuối board; tối đa 20 list mỗi board.

**Làm theo thứ tự**

1. `src/lib/position.ts`: thêm `positionAtEnd(last)`: nhận position lớn nhất hiện có (hoặc `null`), trả `last + POSITION_STEP`, hoặc `POSITION_STEP` (1024) nếu chưa có phần tử nào.
2. `lists.schema.ts`: `idParamSchema` (`id` UUID), `createListSchema` (`title`: trim, 1–100), `updateListSchema` (dùng lại `createListSchema`); kiểu `CreateListInput`, `UpdateListInput`.
3. `lists.repository.ts`: kiểu `ListRow`; `listsRepository` gồm `findById(id, db = pool)`, `lockBoard(db, boardId)`, `count(db, boardId)`, `lastPosition(db, boardId)` (max position hoặc `null`), `create(db, boardId, title, position)`, `updateTitle(id, title)`, `remove(id)`.
4. `lists.service.ts`:
   - `toDto`: `id`, `boardId`, `title`, `position`.
   - Hàm cấp module `getAccessible(listId, userId)`: `findById` → không thấy thì `NotFoundError` → `requireBoardMember(list.board_id, userId)` → trả list.
   - `listsService.create(boardId, userId, input)`: `requireBoardMember` → **trong transaction**: `lockBoard` → `count` ≥ `LIMITS.listsPerBoard` → `LimitExceededError` → `lastPosition` → `create` với `positionAtEnd(last)`.
   - `update(id, userId, input)`: `getAccessible` → `updateTitle` (không có dòng thì 404).
   - `remove(id, userId)`: `getAccessible` → `remove` (cascade xoá card).
5. `lists.routes.ts` (`listsRouter`, đều `requireAuth`): `POST /boards/:id/lists` → 201 (param đọc bằng `boardIdParamSchema` của module boards); `PATCH /lists/:id` → 200; `DELETE /lists/:id` → 204 (hai route này đọc param bằng `idParamSchema` của module lists). Cả `create` và `update` trả `toDto`.
6. `src/app.ts`: import `listsRouter`, mount cùng `boardsRouter` ở `/api`.
7. `tests/lists.test.ts` (4 test, xem checklist cuối bước).

**Khái niệm cần nắm**

- **Mẫu "lấy resource → kiểm tra quyền trên board của nó" (mục 5.2).** Route chỉ có `listId`, không có `boardId`. Service lấy list, đọc `list.board_id`, rồi gọi `requireBoardMember(list.board_id, userId)`. Không có list, hoặc có nhưng không phải thành viên đều cho **cùng một lỗi 404**. Đặt mẫu này vào hàm `getAccessible(id, userId)` để các hàm service dùng lại ([bước 5](#p1-b5), [8](03-LABELS-CHECKLIST-FILTER.md#p1-b8), [9](03-LABELS-CHECKLIST-FILTER.md#p1-b9) cũng làm vậy).
- **Nguyên tắc NFR-2:** không bao giờ lấy resource chỉ bằng ID rồi trả về mà chưa kiểm tra thành viên.
- **Position mới luôn ở cuối** vì sắp xếp theo `position` tăng dần.

> **Kỹ thuật: khoá dòng để "đếm rồi chèn" không bị chen**
> - *Vấn đề:* kiểm tra giới hạn là `count(*) >= 20` rồi INSERT. Hai request đồng thời cùng đếm ra 19 và cùng chèn, thành 21 list. Tương tự `max(position) + 1024`: hai request cùng đọc cùng một max, chèn hai list **trùng position**.
> - *Cách làm:* trong transaction, `lockBoard` chạy `SELECT 1 FROM boards WHERE id = $1 FOR NO KEY UPDATE` trước. Dòng board bị khoá đến hết transaction, request thứ hai phải **xếp hàng** chờ, đến lượt nó thì đã thấy list của request đầu.
> - *Vì sao `NO KEY UPDATE` mà không `UPDATE`:* INSERT một list (có khoá ngoại tới board) cần giữ khoá yếu `KEY SHARE` trên dòng board. `FOR UPDATE` xung đột với nó và sẽ chặn cả những lần chèn mà ta không muốn chặn. `FOR NO KEY UPDATE` thì không xung đột với `KEY SHARE`, nhưng vẫn loại trừ nhau giữa các transaction khoá cùng cách.
> - *Cách khác:* `SERIALIZABLE` isolation (đơn giản hơn về ý tưởng nhưng phải tự thử lại khi bị abort), hoặc ràng buộc ở DB (không diễn tả được "tối đa 20" bằng constraint thường).

**Cạm bẫy**

- Khoá phải lấy **trong cùng transaction** với `count` và `INSERT`, và nhớ dùng `db` cho cả bốn hàm (`lockBoard`, `count`, `lastPosition`, `create`).
- Kiểm tra quyền (`requireBoardMember`) làm **trước** khi mở transaction.
- `updateListSchema` và `createListSchema` giống nhau (chỉ có `title`) nên dùng lại được.

**Tự kiểm tra (review)**

- [ ] List mới nằm cuối board (position 4096 sau 3 list mặc định).
- [ ] Đổi tên list → 200, có `title` mới.
- [ ] List thứ 21 → 409 `LIMIT_EXCEEDED`.
- [ ] Người ngoài board sửa/xoá list → 404 (không phải 403).
- [ ] Xoá list không có đoạn code xoá card thủ công (cascade ở DB lo; test ở [bước 5](#p1-b5)).
- [ ] Mọi service gọi `getAccessible`/`requireBoardMember` **trước** khi chạm dữ liệu.
- [ ] `pnpm test`: 32 test.

---

<a id="p1-b5"></a>

## Bước 5. Cards cơ bản

**Mục tiêu.** Tạo, xem, sửa, xoá card; `dueDate`, `dueComplete`, `isOverdue`; tối đa 200 card mỗi list.

**Làm theo thứ tự**

1. `src/lib/dates.ts`: `todayUtc()` trả ngày hôm nay theo UTC, dạng `YYYY-MM-DD`.
2. `cards.schema.ts`: `idParamSchema`; `createCardSchema` (`title`: trim, 1–200; `description`: trim, tối đa 5000, mặc định `""`; `dueDate`: ngày ISO hoặc `null`, tuỳ chọn); `updateCardSchema` (`title`, `description`, `dueDate`, `dueComplete` đều tuỳ chọn, không default, ít nhất một field); kiểu `CreateCardInput`, `UpdateCardInput`.
3. `cards.dto.ts`: kiểu `Progress` (`done`, `total`, `percent`) và hai hàm thuần `toProgress(done, total)`, `isOverdue(dueDate, dueComplete, today)`.
4. `cards.repository.ts`: kiểu `CardRow`, `ChecklistItemRow`, `CardPatch` (`title`, `description`, `dueDate`, `dueComplete`). `cardsRepository`:
   - Card: `findById(id, db = pool)`, `lockList(db, listId)`, `countInList(db, listId)`, `lastPosition(db, listId)`, `create(db, card)` (card gồm `boardId`, `listId`, `title`, `description`, `dueDate`, `position`), `update(id, patch)` (ghi cả 4 cột và `updated_at = now()`), `remove(id)`.
   - Ba hàm đọc cho card đầy đủ: `labelsOfCard(cardId)` (`id`, `name`, `color`, theo tên không phân biệt hoa thường), `assigneesOfCard(cardId)` (`id`, `name`, `email`, theo tên), `listItems(cardId)` (theo `created_at`).
5. `cards.service.ts`:
   - `toItemDto`: `id`, `title`, `isDone`, `createdAt`.
   - Hàm cấp module `toCardDetail(card)`: chạy song song `labelsOfCard`, `assigneesOfCard`, `listItems`, trả `id`, `boardId`, `listId`, `title`, `description`, `position`, `dueDate`, `dueComplete`, `isOverdue` (so với `todayUtc()`), `labels`, `assignees`, `checklistItems`, `progress`, `createdAt`, `updatedAt`.
   - Hàm cấp module `getAccessible(cardId, userId)`: `findById` → không thấy thì `NotFoundError` → `requireBoardMember(card.board_id, userId)` → trả card.
   - `cardsService.create(listId, userId, input)`: `listsRepository.findById` → không thấy thì `NotFoundError` → `requireBoardMember(list.board_id, userId)` → **trong transaction**: `lockList` → `countInList` ≥ `LIMITS.cardsPerList` → `LimitExceededError` → `lastPosition` → `create` (`boardId` lấy từ list, `dueDate` vắng thì `null`, position `positionAtEnd(last)`) → `toCardDetail`.
   - `get(id, userId)`: `getAccessible` → `toCardDetail`.
   - `update(id, userId, input)`: xem hộp kỹ thuật PATCH.
   - `remove(id, userId)`: `getAccessible` → `remove`.
6. `cards.routes.ts` (`cardsRouter`, đều `requireAuth`, param `:id` đọc bằng `idParamSchema` của module cards): `POST /lists/:id/cards` → 201; `GET /cards/:id` → 200; `PATCH /cards/:id` → 200; `DELETE /cards/:id` → 204. Ba route trả dữ liệu đều trả card đầy đủ.
7. `src/app.ts`: import `cardsRouter`, mount cùng các router khác ở `/api`.
8. `tests/cards.test.ts` (6 test, xem checklist cuối bước).

**Khái niệm cần nắm**

- **Giá trị suy ra thay vì lưu (BR-10).** `isOverdue = dueDate < hôm nay AND NOT dueComplete` (không có `dueDate` thì `false`). Nếu lưu thành cột thì ngày qua đi, dữ liệu tự sai mà không ai cập nhật. Tính khi trả response thì luôn đúng.
- **So sánh ngày bằng chuỗi.** `YYYY-MM-DD` có tính chất: so sánh chuỗi theo thứ tự chữ cái = so sánh ngày. Nên `dueDate < today` là phép so sánh chuỗi bình thường, không cần `Date`.
- **Hôm nay = ngày UTC** (`todayUtc()`, cắt 10 ký tự đầu của `toISOString()`), không phải giờ máy.
- **Tiến độ** `toProgress`: `null` khi `total = 0`, ngược lại `percent = Math.round(done / total * 100)`.
- **Card đầy đủ** ghép từ 4 nguồn (card, label, assignee, checklist). Ba truy vấn phụ độc lập nhau nên chạy song song bằng `Promise.all`.
- `cards.board_id` **luôn lấy từ list** (`list.board_id`), không nhận từ client.

> **Kỹ thuật: PATCH "đọc rồi ghi" và trường ba trạng thái**
> - *Ba trạng thái:* với `dueDate`, **vắng mặt** nghĩa là "đừng đụng vào", `null` nghĩa là "xoá hạn", chuỗi nghĩa là "đặt hạn". Trong Zod: `z.iso.date().nullable().optional()`. `undefined` ≠ `null`, nên trong service phải so `!== undefined` chứ không dùng `??` (vì `??` coi `null` như vắng mặt và sẽ không bao giờ xoá được hạn).
> - *Cách làm (`update`):* `getAccessible` lấy card hiện tại, gộp từng field (`title`, `description` dùng `input.x ?? card.x`; `dueDate` dùng `!== undefined`), rồi `cardsRepository.update` ghi **toàn bộ** các cột (không có dòng thì `NotFoundError`) → `toCardDetail`. Đơn giản, dễ kiểm tra; hậu quả là "người ghi sau thắng" (BR-17), đã được chấp nhận ở v1.
> - *Quy tắc BR-10:* sau khi gộp, nếu `dueDate` là `null` thì ép `dueComplete = false`; ngược lại `dueComplete = input.dueComplete ?? card.due_complete`.

> **Kỹ thuật: kiểm tra giới hạn trong transaction có khoá**
> Giống [bước 4](#p1-b4): `lockList` (khoá dòng list, `FOR NO KEY UPDATE`) → `countInList` → `lastPosition` → `create`, tất cả trong một transaction và cùng dùng `db`.

**Cạm bẫy**

- Card mới phải có `board_id` **và** `list_id`; lấy `board_id` từ list vừa tìm được.
- `z.iso.date()` kiểm tra cả ngày không tồn tại (30/02).
- Đừng quên `updated_at = now()` khi sửa.

**Tự kiểm tra (review)**

- [ ] Card mới ở cuối list; card thứ 201 → 409 `LIMIT_EXCEEDED`.
- [ ] `PATCH {}` → 422; `PATCH {title}` giữ nguyên `description`.
- [ ] Hạn hôm qua + chưa xong → `isOverdue: true`; đặt `dueComplete: true` → `false`; `dueDate: null` → `dueComplete` tự về `false`.
- [ ] Người ngoài board đọc/sửa card → 404.
- [ ] Xoá list có 5 card → 204, 5 card biến mất khỏi DB.
- [ ] `pnpm test`: 38 test.

---

<a id="p1-b6"></a>

## Bước 6. Kéo thả (phần khó nhất)

**Mục tiêu.** `POST /cards/:id/move` và `POST /lists/:id/move`. Client chỉ nói "thả vào **trước** phần tử nào" (hoặc xuống cuối), server tự tính vị trí. Mỗi lần kéo chỉ ghi **một dòng** (trừ khi phải đánh số lại).

**Làm theo thứ tự** (đây là bước nên làm bằng TDD)

1. **Viết `tests/position.test.ts` trước** (8 test), rồi sửa `src/lib/position.ts` cho đến khi xanh:
   - Hằng `MIN_GAP = 0.001` đặt cạnh `POSITION_STEP`; kiểu `Sibling` (`id`, `position`) và `InsertPlan` (`position`, `renumbered`: mảng `Sibling` hoặc `null`).
   - `renumber(siblings)`: trả các phần tử theo đúng thứ tự đưa vào với position 1024, 2048, 3072...
   - `planInsert(siblings, beforeId)`: trả `InsertPlan`, hoặc `null` khi `beforeId` không có trong `siblings` (thuật toán bên dưới).
2. Card:
   - `cards.schema.ts`: `moveCardSchema` (`listId` UUID bắt buộc; `beforeCardId` UUID, vắng hoặc `null` = thả xuống cuối), kiểu `MoveCardInput`.
   - `cards.repository.ts` (import kiểu `Sibling`): `siblings(db, listId, excludeId)` (các card khác trong list, sắp theo `position, id`), `setListAndPosition(db, id, listId, position)` (ghi `list_id`, `position`, `updated_at` trong một câu, trả card), `setPositions(db, items)` (ghi nhiều position một lúc).
   - `cards.service.ts`: `move(id, userId, input)`, trả card đầy đủ.
   - `cards.routes.ts`: `POST /cards/:id/move` → 200.
3. List:
   - `lists.schema.ts`: `moveListSchema` (`beforeListId` UUID, vắng hoặc `null` = thả xuống cuối), kiểu `MoveListInput`.
   - `lists.repository.ts` (import kiểu `Sibling`): `siblings(db, boardId, excludeId)`, `setPosition(db, id, position)` (trả list), `setPositions(db, items)`.
   - `lists.service.ts`: `move(id, userId, input)`, trả `toDto` của list.
   - `lists.routes.ts`: `POST /lists/:id/move` → 200.
4. `tests/move.test.ts` (9 test) cho cả list lẫn card, kể cả các trường hợp biên.

**Khái niệm cần nắm**

- Client **không bao giờ gửi `position`** (BR-8). Nếu cho client gửi số thì hai client dễ ghi đè nhau và có thể gửi số bậy. Client gửi **ý định** ("trước card X"), server tính.
- Dữ liệu trong DB là một danh sách đã sắp theo `position`. Kéo thả = **chèn một phần tử vào giữa danh sách**.

> **Thuật toán: Fractional indexing (đánh chỉ số phân số)**
>
> *Bài toán.* Danh sách có thứ tự, hay bị chèn vào giữa. Cách ngây thơ là lưu thứ tự `1, 2, 3, 4...`. Chèn vào giữa 2 và 3 thì phải **dồn** mọi phần tử phía sau lên một: ghi O(n) dòng, với 200 card là 200 `UPDATE` cho một lần kéo, và dễ gây ghi đè khi hai người cùng kéo.
>
> *Ý tưởng.* Dùng **số thực** làm vị trí, chừa **khoảng trống** giữa các phần tử (cách nhau 1024). Muốn chèn vào giữa hai phần tử thì lấy **trung bình cộng** vị trí của chúng. **Chỉ một dòng** (phần tử vừa chèn) bị ghi. Kỹ thuật này Trello, Figma và nhiều app kéo thả khác đang dùng.
>
> *Các trường hợp* (gọi `siblings` là các phần tử khác trong đích, **không** gồm phần tử đang kéo, đã sắp tăng dần; `before` là phần tử mà ta thả ngay phía trước):
>
> | Thả ở đâu | Công thức | Ví dụ |
> | --- | --- | --- |
> | Cuối danh sách (`before = null`) | `positionAtEnd(last)`: `last.position + 1024` (hoặc `1024` nếu rỗng) | `[1024, 2048]` → `3072` |
> | Giữa `prev` và `before` | `(prev.position + before.position) / 2` | giữa `1024` và `2048` → `1536` |
> | Lên đầu (không có `prev`) | `before.position / 2` | trước `1024` → `512` |
>
> Coi "không có prev" là `prev.position = 0` thì hai công thức cuối là một: `lower = prev?.position ?? 0`, `gap = before.position - lower`, `position = lower + gap / 2`.
>
> ```mermaid
> flowchart TD
>     A["siblings (không gồm card đang kéo), beforeId"] --> B{"beforeId = null?"}
>     B -- "có" --> C["position = last + 1024"]
>     B -- "không" --> D{"beforeId có trong siblings?"}
>     D -- "không" --> X["trả null → service ném 404"]
>     D -- "có" --> E["lower = position của phần tử đứng trước (hoặc 0)"]
>     E --> F{"(before - lower) / 2 < 0.001 ?"}
>     F -- "không" --> G["position = lower + (before - lower) / 2"]
>     F -- "có (khe cạn)" --> H["đánh số lại siblings 1024, 2048, ... rồi tính lại"]
>     H --> G
> ```
>
> *Vì sao phải có bước "đánh số lại".* Số thực có độ chính xác hữu hạn, và mỗi lần chèn vào **cùng một khe** là chia đôi khe đó: 1024 → 512 → 256 → ... Sau khoảng **20 lần** liên tiếp, khe chỉ còn cỡ 0.001; hơn nữa thì các số sẽ trùng nhau về mặt máy tính (double chỉ có khoảng 15-16 chữ số có nghĩa) và thứ tự hỏng. Vì thế đặt **ngưỡng** `MIN_GAP = 0.001`: khi nửa khe (`gap / 2`) nhỏ hơn `MIN_GAP` thì gọi `renumber` **đánh số lại cả danh sách** thành 1024, 2048, 3072... (O(n) nhưng hiếm xảy ra), rồi gọi lại `planInsert` **đúng một lần** trên danh sách mới (lúc này chắc chắn đủ khe) và trả `renumbered` là danh sách mới đó. Đánh đổi chung: *thường O(1) ghi, hiếm khi O(n)*.
>
> *Thiết kế dễ test.* `planInsert(siblings, beforeId)` là hàm thuần trả `{ position, renumbered }`: `renumbered` là `null` hoặc danh sách `(id, position mới)` cần ghi xuống DB. Hàm không biết DB, nên test được bằng vài mảng số (xem `position.test.ts`). Service chỉ việc: lấy `siblings` → gọi hàm → (nếu có `renumbered` thì ghi) → ghi vị trí mới.
>
> *Cách khác & đánh đổi.*
> - **Số nguyên + dồn**: dễ hiểu nhất, nhưng ghi O(n) mỗi lần (xem trên).
> - **Danh sách liên kết** (`prev_id`/`next_id`): chèn O(1), nhưng sắp xếp cần truy vấn đệ quy, hỏng dây chuyền khi lỗi.
> - **Chuỗi (LexoRank của Jira)**: không bao giờ cạn "độ chính xác" theo cách này, nhưng phức tạp hơn nhiều. Số thực + đánh số lại là điểm cân bằng tốt cho quy mô 200 card/list.

> **Kỹ thuật: ghi nhiều dòng bằng một câu SQL (`unnest`)**
> Đánh số lại cần cập nhật N dòng. Thay vì N câu `UPDATE`, `setPositions` truyền hai mảng (`ids`, `positions`) và dùng `UPDATE ... FROM unnest($1::uuid[], $2::float8[])` nối theo `id`. Một lần gọi DB. Ép kiểu mảng (`::uuid[]`, `::float8[]`) là bắt buộc để Postgres hiểu.

> **Kỹ thuật: khoá để hai người cùng kéo không hỏng thứ tự**
> Quy trình "đọc `siblings` → tính → ghi" có race: hai request cùng đọc một danh sách rồi cùng chèn vào cùng một khe sẽ ra **hai card trùng position**. Trong transaction, khoá trước khi đọc `siblings` (`FOR NO KEY UPDATE`, như [bước 4](#p1-b4)): card thì `lockList` dòng list **đích**; list thì `lockBoard` dòng board. Hai lần kéo vào cùng chỗ sẽ xếp hàng.

**Thứ tự trong hai hàm `move`**

- `cardsService.move`: `getAccessible(card)` → `beforeId = beforeCardId ?? null`; nếu `beforeId` là chính card thì trả ngay `toCardDetail` (không đọc list đích, không ghi gì) → `listsRepository.findById(listId)`; không có hoặc khác `board_id` của card → `NotFoundError` → **transaction**: `lockList(list đích)` → `siblings` → `planInsert`; `null` → `NotFoundError` → có `renumbered` thì `setPositions` → `setListAndPosition` → `toCardDetail`.
- `listsService.move`: `getAccessible(list)` → `beforeId = beforeListId ?? null`; là chính list thì trả ngay `toDto` → **transaction**: `lockBoard(list.board_id)` → `siblings` → `planInsert`; `null` → `NotFoundError` → có `renumbered` thì `setPositions` → `setPosition` → `toDto`.

**Các trường hợp biên phải xử lý**

| Trường hợp | Kết quả |
| --- | --- |
| `beforeId` là chính phần tử đang kéo | Thả vào đúng chỗ cũ: trả 200, **không đổi gì** |
| `beforeId` không nằm trong list/board đích | 404 |
| List đích thuộc board **khác** (BR-7) | 404, card không đổi |
| Kéo sang list khác | Cập nhật cả `list_id` lẫn `position` trong cùng một câu `UPDATE` (`setListAndPosition`) |
| Khe cạn | Đánh số lại rồi chèn; thứ tự vẫn đúng |

**Cạm bẫy**

- Lấy `siblings` phải **loại trừ chính phần tử đang kéo** (`id <> $2`), nếu không `prev` có thể là chính nó.
- Sắp xếp phải thêm `id` làm khoá phụ (`ORDER BY position, id`) để thứ tự ổn định khi hai phần tử có position bằng nhau.
- Kiểm tra list đích **cùng board** bằng `target.board_id !== card.board_id`, đừng chỉ kiểm tra "list có tồn tại".
- Dùng `db` của transaction cho mọi hàm sau khi khoá: `siblings`, `setPositions`, `setListAndPosition` / `setPosition`.

**Tự kiểm tra (review)**

- [ ] `position.test.ts` phủ: `positionAtEnd` (rỗng → 1024, 3072 → 4096), `renumber`, thả cuối (kể cả danh sách rỗng), giữa, đầu, `beforeId` lạ → `null`, khe cạn (đánh số lại rồi ra 1536), và vòng lặp chèn 40 lần vào một khe (có đánh số lại, thứ tự đúng).
- [ ] `move.test.ts`, list: đổi thứ tự (lên đầu, xuống cuối); `beforeListId` của board khác → 404; người ngoài board → 404.
- [ ] `move.test.ts`, card: kéo A vào giữa B và C → position 2560, thứ tự B, A, C **và chỉ A bị đổi position**; thả xuống cuối và lên đầu; kéo sang list khác cùng board; kéo sang list của board khác → 404 và card không đổi; `beforeCardId` không nằm trong list đích → 404.
- [ ] Chèn liên tiếp 24 lần vào một khe: thứ tự vẫn đúng, position nhỏ nhất vẫn lớn hơn 0.001 (không trôi về 0).
- [ ] `pnpm test`: 55 test.

---

<a id="p1-b7"></a>

## Bước 7. Xem cả board trong một lần gọi

**Mục tiêu.** `GET /boards/:id` trả board, thành viên, label, và `lists[]` đã sắp xếp, mỗi list có `cards[]` đã sắp xếp. Số truy vấn **cố định**, kể cả 20 list × 200 card.

**Làm theo thứ tự**

1. Module labels (mới), chỉ phần đọc:
   - `labels.dto.ts`: `toLabelDto` (`id`, `name`, `color`).
   - `labels.repository.ts`: kiểu `LabelRow`; `labelsRepository.listByBoard(boardId)` (theo tên không phân biệt hoa thường).
2. `lists.repository.ts`: `listByBoard(boardId)` (theo `position, id`).
3. `cards.dto.ts`: kiểu `CardSummaryRow` (`id`, `list_id`, `title`, `position`, `due_date`, `due_complete`, `label_ids`, `assignee_ids`, `checklist_done`, `checklist_total`) và `toCardSummary(row, today)` trả `id`, `listId`, `title`, `position`, `dueDate`, `dueComplete`, `isOverdue`, `labelIds`, `assigneeIds`, `progress`.
4. `cards.repository.ts` (import kiểu `CardSummaryRow`): `listSummaries(boardId)`: **một** câu SQL lấy mọi card của board ở dạng `CardSummaryRow`.
5. `boards.service.ts`: viết lại `get(boardId, userId)`: `requireBoardMember` → `today = todayUtc()` → `Promise.all` 5 truy vấn: `boardsRepository.findById`, `boardsRepository.listMembers`, `labelsRepository.listByBoard`, `listsRepository.listByBoard`, `cardsRepository.listSummaries` → không có board thì `NotFoundError` → gom card theo list bằng `Map` (mỗi card qua `toCardSummary`) → trả board + `role` + `members` (`userId`, `name`, `email`, `role`) + `labels` (`toLabelDto`) + `lists` (`id`, `title`, `position`, `cards`).
6. `tests/board-view.test.ts` (3 test), trong đó có test **đếm số truy vấn**.

**Khái niệm cần nắm**

> **Vấn đề: N+1 truy vấn**
> Cách ngây thơ: lấy danh sách list (1 truy vấn), rồi với **mỗi list** lấy card của nó (N truy vấn), rồi với **mỗi card** lấy label, người được giao, checklist (M truy vấn nữa). Board lớn thành hàng nghìn lần gọi DB, mỗi lần mất vài mili-giây vì còn phải đi qua mạng: chậm.
>
> **Cách làm đúng:** lấy **theo lô** — một truy vấn lấy *tất cả* card của board, và các thông tin phụ (label, assignee, tiến độ) được **gom ngay trong truy vấn đó**. Số truy vấn không phụ thuộc số card: 5 truy vấn (board, thành viên, label, list, card) chạy song song bằng `Promise.all`, cộng 1 truy vấn kiểm tra quyền.

> **Kỹ thuật: gom nhiều-nhiều bằng subquery `ARRAY(...)`**
> - *Vấn đề:* mỗi card có nhiều label, nhiều assignee. Nếu `JOIN` thẳng cả hai thì số dòng nhân lên (3 label × 2 người = 6 dòng cho 1 card) rồi phải `GROUP BY` để gộp lại, vừa chậm vừa dễ sai.
> - *Cách làm:* với mỗi card, dùng subquery `ARRAY(SELECT label_id FROM card_labels WHERE card_id = c.id)` để lấy thẳng mảng ID (assignee cũng vậy, cả hai sắp theo ID). Mỗi card vẫn **một dòng**. Tiến độ checklist là hai subquery `count(*)` (`checklist_done`, `checklist_total`). Postgres thực hiện toàn bộ trong **một** câu SQL: đây vẫn là một lần gọi từ app, không phải N+1 (N+1 là N lần round-trip từ app tới DB).
> - Ép `count(*)::int` vì mặc định Postgres trả `bigint` và thư viện `pg` biến nó thành **chuỗi**.

> **Kỹ thuật: gom card vào list bằng `Map`**
> Ta có mảng phẳng `cards` (đã sắp theo list rồi theo position) và mảng `lists`. Duyệt `cards` một lần, nhét mỗi card vào `Map<listId, card[]>`; rồi với mỗi list lấy mảng từ Map. Độ phức tạp O(số card + số list), không lồng vòng lặp (lồng vòng lặp là O(list × card)).

> **Kỹ thuật: test "không N+1" bằng cách đếm truy vấn**
> Dùng `vi.spyOn(pool, "query")`, gọi API với board nhỏ, ghi số lần gọi, rồi gọi với board lớn (thêm 17 list cho đủ 20, mỗi list 200 card chèn nhanh bằng `generate_series` trong SQL), và khẳng định hai số **bằng nhau**. Thêm khẳng định thời gian dưới 300 ms (NFR-3).

**Cạm bẫy**

- `ORDER BY` card phải theo **vị trí list rồi vị trí card** (JOIN `lists`), thêm `id` làm khoá phụ, để thứ tự giống hệt trên màn hình.
- Card trong board chỉ là dạng **tóm tắt** (không có `description`, không có `checklistItems`); label và assignee là danh sách **ID**, client tra trong `labels[]` và `members[]` của cùng response.
- `Map.get(...) ?? []`: list không có card vẫn phải có `cards: []`.

**Tự kiểm tra (review)**

- [ ] `GET /boards/:id` trả đúng thứ tự list và card; card có `isOverdue`, `progress` (`null` khi chưa có việc con), `labelIds`, `assigneeIds` đúng.
- [ ] Thứ tự list đổi theo `move` (đọc qua `GET /boards/:id`).
- [ ] Test đếm truy vấn xanh (số lần gọi bằng nhau giữa board nhỏ và board 20 × 200), dưới 300 ms.
- [ ] Không có `await` trong vòng `for` để lấy dữ liệu theo từng list/card.
- [ ] Người ngoài board → 404 (vẫn qua `requireBoardMember`; test ở [bước 3](01-SETUP-BOARDS.md#p1-b3)).
- [ ] `pnpm test`: 58 test.

---

<a id="loi-hay-gap"></a>

# LỖI HAY GẶP (BƯỚC 4–7)

| Triệu chứng | Nguyên nhân thường gặp |
| --- | --- |
| Hai card cùng `position` sau khi kéo | Quên khoá list (`FOR NO KEY UPDATE`) hoặc đọc `siblings` ngoài transaction ([Bước 6](#p1-b6)). |
| `PATCH {dueDate: null}` không xoá được hạn | Dùng `??` thay vì `!== undefined` cho `dueDate` ([Bước 5](#p1-b5)). |
| Lỗi `could not determine data type of parameter $n` | Thiếu ép kiểu (`::date`, `::uuid[]`, `::float8[]`) ở tham số truyền vào SQL. |
| `memberCount`/`count` là chuỗi `"3"` thay vì số `3` | Thiếu `::int` sau `count(*)` (kể cả trong subquery của `listSummaries`). |

---

# PHẦN 2. CODE ĐÁP ÁN (copy chạy được)

Mở phần này **sau khi** bạn tự làm xong bước tương ứng ở Phần 1. Cách đọc (tạo file, thay đoạn, thêm sau đoạn): xem [README → Cách đọc Phần 2](README.md#cach-doc-phan-2).

---

<a id="p2-b4"></a>

## Bước 4. Lists

**Sửa file `src/lib/position.ts`**

Thêm vào **cuối file**:

```ts
/** Đặt ở cuối: position của phần tử cuối + 1024 (hoặc 1024 nếu danh sách rỗng). */
export function positionAtEnd(last: number | null): number {
  return last === null ? POSITION_STEP : last + POSITION_STEP;
}
```

**Tạo file `src/modules/lists/lists.schema.ts`**

```ts
import { z } from "zod";

export const idParamSchema = z.object({ id: z.uuid() });

export const createListSchema = z.object({ title: z.string().trim().min(1).max(100) });
export const updateListSchema = createListSchema;

export type CreateListInput = z.infer<typeof createListSchema>;
export type UpdateListInput = z.infer<typeof updateListSchema>;
```

**Tạo file `src/modules/lists/lists.repository.ts`**

```ts
import { type Db, pool, query } from "@/db/pool";

export interface ListRow {
  id: string;
  board_id: string;
  title: string;
  position: number;
  created_at: Date;
}

export const listsRepository = {
  async findById(id: string, db: Db = pool): Promise<ListRow | undefined> {
    const { rows } = await db.query<ListRow>("SELECT * FROM lists WHERE id = $1", [id]);
    return rows[0];
  },

  /**
   * Khoá dòng board đến hết transaction: các thao tác "đếm rồi chèn" / "đọc thứ tự rồi ghi"
   * trên cùng board phải xếp hàng, không chạy chen nhau.
   * NO KEY UPDATE (không phải UPDATE): vẫn cho INSERT list/card có FK trỏ vào board.
   */
  async lockBoard(db: Db, boardId: string): Promise<void> {
    await db.query("SELECT 1 FROM boards WHERE id = $1 FOR NO KEY UPDATE", [boardId]);
  },

  async count(db: Db, boardId: string): Promise<number> {
    const { rows } = await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM lists WHERE board_id = $1",
      [boardId],
    );
    return rows[0]?.n ?? 0;
  },

  async lastPosition(db: Db, boardId: string): Promise<number | null> {
    const { rows } = await db.query<{ p: number | null }>(
      "SELECT max(position) AS p FROM lists WHERE board_id = $1",
      [boardId],
    );
    return rows[0]?.p ?? null;
  },

  async create(db: Db, boardId: string, title: string, position: number): Promise<ListRow> {
    const { rows } = await db.query<ListRow>(
      "INSERT INTO lists(board_id, title, position) VALUES ($1, $2, $3) RETURNING *",
      [boardId, title, position],
    );
    const row = rows[0];
    if (!row) throw new Error("Insert returned no row");
    return row;
  },

  async updateTitle(id: string, title: string): Promise<ListRow | undefined> {
    const { rows } = await query<ListRow>("UPDATE lists SET title = $2 WHERE id = $1 RETURNING *", [
      id,
      title,
    ]);
    return rows[0];
  },

  async remove(id: string): Promise<void> {
    await query("DELETE FROM lists WHERE id = $1", [id]);
  },
};
```

**Tạo file `src/modules/lists/lists.service.ts`**

```ts
import { withTransaction } from "@/db/pool";
import { LimitExceededError, NotFoundError } from "@/errors";
import { LIMITS } from "@/lib/limits";
import { positionAtEnd } from "@/lib/position";
import { requireBoardMember } from "@/modules/boards/board-access";
import { type ListRow, listsRepository } from "./lists.repository";
import type { CreateListInput, UpdateListInput } from "./lists.schema";

const toDto = (l: ListRow) => ({
  id: l.id,
  boardId: l.board_id,
  title: l.title,
  position: l.position,
});

/** Lấy list rồi kiểm tra quyền trên board chứa nó (mục 5.2). Không thấy hoặc không phải member: 404. */
async function getAccessible(listId: string, userId: string): Promise<ListRow> {
  const list = await listsRepository.findById(listId);
  if (!list) throw new NotFoundError("List not found");
  await requireBoardMember(list.board_id, userId);
  return list;
}

export const listsService = {
  async create(boardId: string, userId: string, input: CreateListInput) {
    await requireBoardMember(boardId, userId);
    return withTransaction(async (db) => {
      await listsRepository.lockBoard(db, boardId); // chống hai request cùng lọt qua giới hạn 20
      if ((await listsRepository.count(db, boardId)) >= LIMITS.listsPerBoard) {
        throw new LimitExceededError(`A board has at most ${LIMITS.listsPerBoard} lists`);
      }
      const last = await listsRepository.lastPosition(db, boardId);
      return toDto(await listsRepository.create(db, boardId, input.title, positionAtEnd(last)));
    });
  },

  async update(id: string, userId: string, input: UpdateListInput) {
    await getAccessible(id, userId);
    const updated = await listsRepository.updateTitle(id, input.title);
    if (!updated) throw new NotFoundError("List not found");
    return toDto(updated);
  },

  async remove(id: string, userId: string) {
    await getAccessible(id, userId);
    await listsRepository.remove(id); // cascade xoá card trong list
  },
};
```

**Tạo file `src/modules/lists/lists.routes.ts`**

```ts
import { Router } from "express";
import { currentUser, requireAuth } from "@/middleware/auth";
import { boardIdParamSchema } from "@/modules/boards/boards.schema";
import { createListSchema, idParamSchema, updateListSchema } from "./lists.schema";
import { listsService } from "./lists.service";

export const listsRouter = Router();

listsRouter.post("/boards/:id/lists", requireAuth, async (req, res) => {
  const { id } = boardIdParamSchema.parse(req.params);
  const list = await listsService.create(id, currentUser(req).id, createListSchema.parse(req.body));
  res.status(201).json(list);
});

listsRouter.patch("/lists/:id", requireAuth, async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await listsService.update(id, currentUser(req).id, updateListSchema.parse(req.body)));
});

listsRouter.delete("/lists/:id", requireAuth, async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  await listsService.remove(id, currentUser(req).id);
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
import { coursesRouter } from "./modules/courses/courses.routes";
import { healthRouter } from "./modules/health/health.routes";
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
  app.use("/api", boardsRouter, listsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
```

**Tạo file `tests/lists.test.ts`**

```ts
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "@/db/migrate";
import { closePool } from "@/db/pool";
import { app, bearer, boardWithLists, listTitles, registerUser } from "./helpers";

beforeAll(migrate);
afterAll(closePool);

describe("lists", () => {
  it("list mới nằm cuối board", async () => {
    const an = await registerUser();
    const { boardId } = await boardWithLists(an);
    const res = await request(app)
      .post(`/api/boards/${boardId}/lists`)
      .set(bearer(an))
      .send({ title: "Review" });
    expect(res.status).toBe(201);
    expect(res.body.position).toBe(4096);
    expect(await listTitles(boardId)).toEqual(["To Do", "Doing", "Done", "Review"]);
  });

  it("đổi tên list", async () => {
    const an = await registerUser();
    const { todo } = await boardWithLists(an);
    const res = await request(app)
      .patch(`/api/lists/${todo}`)
      .set(bearer(an))
      .send({ title: "Backlog" });
    expect(res.status).toBe(200);
    expect(res.body.title).toBe("Backlog");
  });

  it("giới hạn 20 list mỗi board -> 409 LIMIT_EXCEEDED", async () => {
    const an = await registerUser();
    const { boardId } = await boardWithLists(an);
    for (let i = 0; i < 17; i++) {
      await request(app)
        .post(`/api/boards/${boardId}/lists`)
        .set(bearer(an))
        .send({ title: `L${i}` });
    }
    const res = await request(app)
      .post(`/api/boards/${boardId}/lists`)
      .set(bearer(an))
      .send({ title: "thứ 21" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("LIMIT_EXCEEDED");
  });

  it("người ngoài board không sửa/xoá được list -> 404", async () => {
    const an = await registerUser();
    const lan = await registerUser();
    const { todo } = await boardWithLists(an);
    const patch = await request(app)
      .patch(`/api/lists/${todo}`)
      .set(bearer(lan))
      .send({ title: "x" });
    const del = await request(app).delete(`/api/lists/${todo}`).set(bearer(lan));
    expect([patch.status, del.status]).toEqual([404, 404]);
  });
});
```

**Chạy kiểm tra:** bản đáp án 32 test.

---

<a id="p2-b5"></a>

## Bước 5. Cards cơ bản

**Tạo file `src/lib/dates.ts`**

```ts
/** Ngày hôm nay theo UTC, dạng `YYYY-MM-DD` (v1 cố ý không hỗ trợ múi giờ). */
export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}
```

**Tạo file `src/modules/cards/cards.schema.ts`**

```ts
import { z } from "zod";

export const idParamSchema = z.object({ id: z.uuid() });

const title = z.string().trim().min(1).max(200);
const description = z.string().trim().max(5000);
const dueDate = z.iso.date().nullable(); // "YYYY-MM-DD" hoặc null

export const createCardSchema = z.object({
  title,
  description: description.default(""),
  dueDate: dueDate.optional(),
});

export const updateCardSchema = z
  .object({
    title: title.optional(),
    description: description.optional(),
    dueDate: dueDate.optional(),
    dueComplete: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "At least one field is required" });

export type CreateCardInput = z.infer<typeof createCardSchema>;
export type UpdateCardInput = z.infer<typeof updateCardSchema>;
```

**Tạo file `src/modules/cards/cards.dto.ts`**

```ts
export interface Progress {
  done: number;
  total: number;
  percent: number;
}

/** Tiến độ checklist (CHECK-4): `null` khi chưa có việc con nào. */
export function toProgress(done: number, total: number): Progress | null {
  if (total === 0) return null;
  return { done, total, percent: Math.round((done / total) * 100) };
}

/** Quá hạn là giá trị tính ra, không lưu (BR-10). So chuỗi `YYYY-MM-DD` là đủ vì chúng sắp đúng thứ tự. */
export function isOverdue(dueDate: string | null, dueComplete: boolean, today: string): boolean {
  return dueDate !== null && dueDate < today && !dueComplete;
}
```

**Tạo file `src/modules/cards/cards.repository.ts`**

```ts
import { type Db, pool, query } from "@/db/pool";

export interface CardRow {
  id: string;
  board_id: string;
  list_id: string;
  title: string;
  description: string;
  position: number;
  due_date: string | null;
  due_complete: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface ChecklistItemRow {
  id: string;
  card_id: string;
  title: string;
  is_done: boolean;
  created_at: Date;
}

export interface CardPatch {
  title: string;
  description: string;
  dueDate: string | null;
  dueComplete: boolean;
}

export const cardsRepository = {
  // ---------- card ----------
  async findById(id: string, db: Db = pool): Promise<CardRow | undefined> {
    const { rows } = await db.query<CardRow>("SELECT * FROM cards WHERE id = $1", [id]);
    return rows[0];
  },

  /** Khoá dòng list đến hết transaction (xem lists.repository.lockBoard). */
  async lockList(db: Db, listId: string): Promise<void> {
    await db.query("SELECT 1 FROM lists WHERE id = $1 FOR NO KEY UPDATE", [listId]);
  },

  async countInList(db: Db, listId: string): Promise<number> {
    const { rows } = await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM cards WHERE list_id = $1",
      [listId],
    );
    return rows[0]?.n ?? 0;
  },

  async lastPosition(db: Db, listId: string): Promise<number | null> {
    const { rows } = await db.query<{ p: number | null }>(
      "SELECT max(position) AS p FROM cards WHERE list_id = $1",
      [listId],
    );
    return rows[0]?.p ?? null;
  },

  async create(
    db: Db,
    card: {
      boardId: string;
      listId: string;
      title: string;
      description: string;
      dueDate: string | null;
      position: number;
    },
  ): Promise<CardRow> {
    const { rows } = await db.query<CardRow>(
      `INSERT INTO cards(board_id, list_id, title, description, due_date, position)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [card.boardId, card.listId, card.title, card.description, card.dueDate, card.position],
    );
    const row = rows[0];
    if (!row) throw new Error("Insert returned no row");
    return row;
  },

  async update(id: string, patch: CardPatch): Promise<CardRow | undefined> {
    const { rows } = await query<CardRow>(
      `UPDATE cards SET title = $2, description = $3, due_date = $4, due_complete = $5,
         updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id, patch.title, patch.description, patch.dueDate, patch.dueComplete],
    );
    return rows[0];
  },

  async remove(id: string): Promise<void> {
    await query("DELETE FROM cards WHERE id = $1", [id]);
  },

  // ---------- label / assignee của một card ----------
  async labelsOfCard(cardId: string) {
    const { rows } = await query<{ id: string; name: string; color: string }>(
      `SELECT l.id, l.name, l.color FROM card_labels cl JOIN labels l ON l.id = cl.label_id
       WHERE cl.card_id = $1 ORDER BY lower(l.name), l.id`,
      [cardId],
    );
    return rows;
  },

  async assigneesOfCard(cardId: string) {
    const { rows } = await query<{ id: string; name: string; email: string }>(
      `SELECT u.id, u.name, u.email FROM card_assignees ca JOIN users u ON u.id = ca.user_id
       WHERE ca.card_id = $1 ORDER BY u.name, u.id`,
      [cardId],
    );
    return rows;
  },

  // ---------- checklist ----------
  async listItems(cardId: string): Promise<ChecklistItemRow[]> {
    const { rows } = await query<ChecklistItemRow>(
      "SELECT * FROM checklist_items WHERE card_id = $1 ORDER BY created_at, id",
      [cardId],
    );
    return rows;
  },
};
```

**Tạo file `src/modules/cards/cards.service.ts`**

```ts
import { withTransaction } from "@/db/pool";
import { LimitExceededError, NotFoundError } from "@/errors";
import { todayUtc } from "@/lib/dates";
import { LIMITS } from "@/lib/limits";
import { positionAtEnd } from "@/lib/position";
import { requireBoardMember } from "@/modules/boards/board-access";
import { listsRepository } from "@/modules/lists/lists.repository";
import { isOverdue, toProgress } from "./cards.dto";
import { type CardRow, type ChecklistItemRow, cardsRepository } from "./cards.repository";
import type { CreateCardInput, UpdateCardInput } from "./cards.schema";

const toItemDto = (i: ChecklistItemRow) => ({
  id: i.id,
  title: i.title,
  isDone: i.is_done,
  createdAt: i.created_at,
});

/** Card đầy đủ (CARD-2): ghép card + label + assignee + checklist; 3 truy vấn chạy song song. */
async function toCardDetail(card: CardRow) {
  const [labels, assignees, items] = await Promise.all([
    cardsRepository.labelsOfCard(card.id),
    cardsRepository.assigneesOfCard(card.id),
    cardsRepository.listItems(card.id),
  ]);
  const done = items.filter((i) => i.is_done).length;
  return {
    id: card.id,
    boardId: card.board_id,
    listId: card.list_id,
    title: card.title,
    description: card.description,
    position: card.position,
    dueDate: card.due_date,
    dueComplete: card.due_complete,
    isOverdue: isOverdue(card.due_date, card.due_complete, todayUtc()),
    labels,
    assignees,
    checklistItems: items.map(toItemDto),
    progress: toProgress(done, items.length),
    createdAt: card.created_at,
    updatedAt: card.updated_at,
  };
}

/** Lấy card rồi kiểm tra quyền trên board chứa nó (mục 5.2). */
async function getAccessible(cardId: string, userId: string): Promise<CardRow> {
  const card = await cardsRepository.findById(cardId);
  if (!card) throw new NotFoundError("Card not found");
  await requireBoardMember(card.board_id, userId);
  return card;
}

export const cardsService = {
  // ---------- card ----------
  async create(listId: string, userId: string, input: CreateCardInput) {
    const list = await listsRepository.findById(listId);
    if (!list) throw new NotFoundError("List not found");
    await requireBoardMember(list.board_id, userId);

    const card = await withTransaction(async (db) => {
      await cardsRepository.lockList(db, listId);
      if ((await cardsRepository.countInList(db, listId)) >= LIMITS.cardsPerList) {
        throw new LimitExceededError(`A list has at most ${LIMITS.cardsPerList} cards`);
      }
      const last = await cardsRepository.lastPosition(db, listId);
      return cardsRepository.create(db, {
        boardId: list.board_id,
        listId,
        title: input.title,
        description: input.description,
        dueDate: input.dueDate ?? null,
        position: positionAtEnd(last),
      });
    });
    return toCardDetail(card);
  },

  async get(id: string, userId: string) {
    return toCardDetail(await getAccessible(id, userId));
  },

  /** PATCH một phần (BR-14): field nào không gửi thì giữ giá trị cũ. */
  async update(id: string, userId: string, input: UpdateCardInput) {
    const card = await getAccessible(id, userId);
    const dueDate = input.dueDate !== undefined ? input.dueDate : card.due_date;
    // BR-10: không có hạn chót thì "đã xong hạn" vô nghĩa, luôn về false.
    const dueComplete = dueDate === null ? false : (input.dueComplete ?? card.due_complete);
    const updated = await cardsRepository.update(id, {
      title: input.title ?? card.title,
      description: input.description ?? card.description,
      dueDate,
      dueComplete,
    });
    if (!updated) throw new NotFoundError("Card not found");
    return toCardDetail(updated);
  },

  async remove(id: string, userId: string) {
    await getAccessible(id, userId);
    await cardsRepository.remove(id);
  },
};
```

**Tạo file `src/modules/cards/cards.routes.ts`**

```ts
import { Router } from "express";
import { currentUser, requireAuth } from "@/middleware/auth";
import { createCardSchema, idParamSchema, updateCardSchema } from "./cards.schema";
import { cardsService } from "./cards.service";

export const cardsRouter = Router();

// ---------- card ----------
cardsRouter.post("/lists/:id/cards", requireAuth, async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  const card = await cardsService.create(id, currentUser(req).id, createCardSchema.parse(req.body));
  res.status(201).json(card);
});

cardsRouter.get("/cards/:id", requireAuth, async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await cardsService.get(id, currentUser(req).id));
});

cardsRouter.patch("/cards/:id", requireAuth, async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await cardsService.update(id, currentUser(req).id, updateCardSchema.parse(req.body)));
});

cardsRouter.delete("/cards/:id", requireAuth, async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  await cardsService.remove(id, currentUser(req).id);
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
  app.use("/api", boardsRouter, listsRouter, cardsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
```

**Tạo file `tests/cards.test.ts`**

```ts
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "@/db/migrate";
import { closePool, pool } from "@/db/pool";
import {
  app,
  bearer,
  boardWithLists,
  cardTitles,
  createCard,
  dayOffset,
  registerUser,
} from "./helpers";

beforeAll(migrate);
afterAll(closePool);

describe("cards", () => {
  it("card mới nằm cuối list", async () => {
    const an = await registerUser();
    const { todo } = await boardWithLists(an);
    await createCard(an, todo, "A");
    await createCard(an, todo, "B");
    expect(await cardTitles(todo)).toEqual(["A", "B"]);
  });

  it("PATCH body rỗng -> 422; PATCH một phần giữ nguyên field khác", async () => {
    const an = await registerUser();
    const { todo } = await boardWithLists(an);
    const card = await createCard(an, todo, "Gốc", { description: "mô tả" });
    const empty = await request(app).patch(`/api/cards/${card.id}`).set(bearer(an)).send({});
    expect(empty.status).toBe(422);
    const res = await request(app)
      .patch(`/api/cards/${card.id}`)
      .set(bearer(an))
      .send({ title: "Mới" });
    expect(res.body.title).toBe("Mới");
    expect(res.body.description).toBe("mô tả");
  });

  it("isOverdue: hạn hôm qua + chưa xong = true; đánh dấu xong = false; xoá hạn = dueComplete false", async () => {
    const an = await registerUser();
    const { todo } = await boardWithLists(an);
    const card = await createCard(an, todo, "Trễ", { dueDate: dayOffset(-1) });
    const detail = await request(app).get(`/api/cards/${card.id}`).set(bearer(an));
    expect(detail.body.dueDate).toBe(dayOffset(-1));
    expect(detail.body.isOverdue).toBe(true);

    const done = await request(app)
      .patch(`/api/cards/${card.id}`)
      .set(bearer(an))
      .send({ dueComplete: true });
    expect(done.body.isOverdue).toBe(false);

    const cleared = await request(app)
      .patch(`/api/cards/${card.id}`)
      .set(bearer(an))
      .send({ dueDate: null });
    expect(cleared.body.dueDate).toBeNull();
    expect(cleared.body.dueComplete).toBe(false);
    expect(cleared.body.isOverdue).toBe(false);
  });

  it("card thứ 201 trong một list -> 409 LIMIT_EXCEEDED", async () => {
    const an = await registerUser();
    const { boardId, todo } = await boardWithLists(an);
    await pool.query(
      `INSERT INTO cards(board_id, list_id, title, position)
       SELECT $1, $2, 'c' || g, g * 1024 FROM generate_series(1, 200) g`,
      [boardId, todo],
    );
    const res = await request(app)
      .post(`/api/lists/${todo}/cards`)
      .set(bearer(an))
      .send({ title: "201" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("LIMIT_EXCEEDED");
  });

  it("người ngoài board không đọc/sửa card -> 404", async () => {
    const an = await registerUser();
    const lan = await registerUser();
    const { todo } = await boardWithLists(an);
    const card = await createCard(an, todo);
    const get = await request(app).get(`/api/cards/${card.id}`).set(bearer(lan));
    const patch = await request(app)
      .patch(`/api/cards/${card.id}`)
      .set(bearer(lan))
      .send({ title: "x" });
    expect([get.status, patch.status]).toEqual([404, 404]);
  });

  it("xoá list có 5 card: 5 card biến mất", async () => {
    const an = await registerUser();
    const { todo } = await boardWithLists(an);
    for (let i = 0; i < 5; i++) await createCard(an, todo, `c${i}`);
    const res = await request(app).delete(`/api/lists/${todo}`).set(bearer(an));
    expect(res.status).toBe(204);
    const { rows } = await pool.query("SELECT 1 FROM cards WHERE list_id = $1", [todo]);
    expect(rows).toHaveLength(0);
  });
});
```

**Điểm cần để ý khi đối chiếu**

- `cardsService.update`: `dueDate` so `!== undefined`, các field khác dùng `??`; dòng `dueComplete = dueDate === null ? false : ...` là BR-10.
- `toCardDetail` chạy ba truy vấn phụ song song bằng `Promise.all`.

**Chạy kiểm tra:** bản đáp án 38 test.

---

<a id="p2-b6"></a>

## Bước 6. Kéo thả

**Sửa file `src/lib/position.ts`**

**Thay** đoạn bắt đầu bằng `export const POSITION_STEP = 1024; // khoảng cách mặc định giữa hai phần tử liền kề` bằng:

```ts
export const POSITION_STEP = 1024; // khoảng cách mặc định giữa hai phần tử liền kề
export const MIN_GAP = 0.001; // khe nhỏ hơn mức này thì phải đánh số lại

export interface Sibling {
  id: string;
  position: number;
}

export interface InsertPlan {
  /** position cho phần tử đang chèn. */
  position: number;
  /** Có giá trị khi phải đánh số lại các anh em: danh sách (id, position mới) cần ghi xuống DB. */
  renumbered: Sibling[] | null;
}
```

Thêm vào **cuối file**:

```ts
/** Đánh số lại 1024, 2048, 3072... giữ nguyên thứ tự đưa vào. */
export function renumber(siblings: Sibling[]): Sibling[] {
  return siblings.map((s, i) => ({ id: s.id, position: (i + 1) * POSITION_STEP }));
}

/**
 * Tính position để chèn một phần tử vào TRƯỚC `beforeId` trong `siblings`.
 *  - `siblings` đã sắp tăng dần và KHÔNG chứa phần tử đang chèn.
 *  - `beforeId = null` nghĩa là thả xuống cuối.
 *  - Trả `null` nếu `beforeId` không nằm trong `siblings` (caller đổi thành 404).
 */
export function planInsert(siblings: Sibling[], beforeId: string | null): InsertPlan | null {
  if (beforeId === null) {
    const last = siblings[siblings.length - 1];
    return { position: positionAtEnd(last ? last.position : null), renumbered: null };
  }
  const index = siblings.findIndex((s) => s.id === beforeId);
  const target = siblings[index];
  if (!target) return null;

  const prev = siblings[index - 1]; // index = 0 thì là undefined (thả lên đầu)
  const lower = prev ? prev.position : 0;
  const gap = target.position - lower;

  if (gap / 2 < MIN_GAP) {
    // Khe quá chật: đánh số lại toàn bộ rồi tính lại trên số mới (lần này chắc chắn đủ khe).
    const fresh = renumber(siblings);
    const plan = planInsert(fresh, beforeId);
    return plan ? { position: plan.position, renumbered: fresh } : null;
  }
  return { position: lower + gap / 2, renumbered: null };
}
```

**Sửa file `src/modules/cards/cards.schema.ts`**

**Thay** đoạn bắt đầu bằng `export type CreateCardInput = z.infer<typeof createCardSchema>;` bằng:

```ts
/** `beforeCardId` vắng mặt hoặc null = thả xuống cuối list. */
export const moveCardSchema = z.object({ listId: z.uuid(), beforeCardId: z.uuid().nullish() });

export type CreateCardInput = z.infer<typeof createCardSchema>;
export type UpdateCardInput = z.infer<typeof updateCardSchema>;
export type MoveCardInput = z.infer<typeof moveCardSchema>;
```

**Sửa file `src/modules/cards/cards.repository.ts`**

**Thay** đoạn bắt đầu bằng `import { type Db, pool, query } from "@/db/pool";` bằng:

```ts
import { type Db, pool, query } from "@/db/pool";
import type { Sibling } from "@/lib/position";
```

Thêm ngay **sau** đoạn bắt đầu bằng `async remove(id: string): Promise<void> {`:

```ts
  /** Các card khác (trừ `excludeId`) trong list, theo thứ tự hiển thị. */
  async siblings(db: Db, listId: string, excludeId: string): Promise<Sibling[]> {
    const { rows } = await db.query<Sibling>(
      `SELECT id, position FROM cards
       WHERE list_id = $1 AND id <> $2 ORDER BY position, id`,
      [listId, excludeId],
    );
    return rows;
  },

  async setListAndPosition(db: Db, id: string, listId: string, position: number): Promise<CardRow> {
    const { rows } = await db.query<CardRow>(
      `UPDATE cards SET list_id = $2, position = $3, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id, listId, position],
    );
    const row = rows[0];
    if (!row) throw new Error("Update returned no row");
    return row;
  },

  /** Đánh số lại nhiều card một lúc: một câu UPDATE ... FROM unnest. */
  async setPositions(db: Db, items: Sibling[]): Promise<void> {
    await db.query(
      `UPDATE cards c SET position = v.position
       FROM unnest($1::uuid[], $2::float8[]) AS v(id, position)
       WHERE c.id = v.id`,
      [items.map((i) => i.id), items.map((i) => i.position)],
    );
  },
```

**Sửa file `src/modules/cards/cards.service.ts`**

**Thay** đoạn bắt đầu bằng `import { withTransaction } from "@/db/pool";` bằng:

```ts
import { withTransaction } from "@/db/pool";
import { LimitExceededError, NotFoundError } from "@/errors";
import { todayUtc } from "@/lib/dates";
import { LIMITS } from "@/lib/limits";
import { planInsert, positionAtEnd } from "@/lib/position";
import { requireBoardMember } from "@/modules/boards/board-access";
import { listsRepository } from "@/modules/lists/lists.repository";
import { isOverdue, toProgress } from "./cards.dto";
import { type CardRow, type ChecklistItemRow, cardsRepository } from "./cards.repository";
import type { CreateCardInput, MoveCardInput, UpdateCardInput } from "./cards.schema";
```

Thêm ngay **sau** đoạn bắt đầu bằng `async update(id: string, userId: string, input: UpdateCardInput) {`:

```ts
  /** Kéo thả card (mục 5.4). */
  async move(id: string, userId: string, input: MoveCardInput) {
    const card = await getAccessible(id, userId);
    const beforeId = input.beforeCardId ?? null;
    if (beforeId === id) return toCardDetail(card); // thả vào đúng chỗ cũ

    // BR-7: list đích phải thuộc CÙNG board. List của board khác -> 404.
    const target = await listsRepository.findById(input.listId);
    if (!target || target.board_id !== card.board_id) throw new NotFoundError("List not found");

    const moved = await withTransaction(async (db) => {
      await cardsRepository.lockList(db, target.id); // xếp hàng các lần thả vào cùng một list
      const siblings = await cardsRepository.siblings(db, target.id, id);
      const plan = planInsert(siblings, beforeId);
      if (!plan) throw new NotFoundError("beforeCardId not found in the target list");
      if (plan.renumbered) await cardsRepository.setPositions(db, plan.renumbered);
      return cardsRepository.setListAndPosition(db, id, target.id, plan.position);
    });
    return toCardDetail(moved);
  },
```

**Sửa file `src/modules/cards/cards.routes.ts`**

**Thay** đoạn bắt đầu bằng `import { Router } from "express";` bằng:

```ts
import { Router } from "express";
import { currentUser, requireAuth } from "@/middleware/auth";
import { createCardSchema, idParamSchema, moveCardSchema, updateCardSchema } from "./cards.schema";
import { cardsService } from "./cards.service";
```

Thêm ngay **sau** đoạn bắt đầu bằng `cardsRouter.patch("/cards/:id", requireAuth, async (req, res) => {`:

```ts
cardsRouter.post("/cards/:id/move", requireAuth, async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await cardsService.move(id, currentUser(req).id, moveCardSchema.parse(req.body)));
});
```

**Sửa file `src/modules/lists/lists.schema.ts`**

**Thay** đoạn bắt đầu bằng `export type CreateListInput = z.infer<typeof createListSchema>;` bằng:

```ts
/** `beforeListId` vắng mặt hoặc null = thả xuống cuối. */
export const moveListSchema = z.object({ beforeListId: z.uuid().nullish() });

export type CreateListInput = z.infer<typeof createListSchema>;
export type UpdateListInput = z.infer<typeof updateListSchema>;
export type MoveListInput = z.infer<typeof moveListSchema>;
```

**Sửa file `src/modules/lists/lists.repository.ts`**

**Thay** đoạn bắt đầu bằng `import { type Db, pool, query } from "@/db/pool";` bằng:

```ts
import { type Db, pool, query } from "@/db/pool";
import type { Sibling } from "@/lib/position";
```

Thêm ngay **sau** đoạn bắt đầu bằng `async remove(id: string): Promise<void> {`:

```ts
  /** Các list khác (trừ `excludeId`) của board, theo thứ tự hiển thị. */
  async siblings(db: Db, boardId: string, excludeId: string): Promise<Sibling[]> {
    const { rows } = await db.query<Sibling>(
      `SELECT id, position FROM lists
       WHERE board_id = $1 AND id <> $2 ORDER BY position, id`,
      [boardId, excludeId],
    );
    return rows;
  },

  async setPosition(db: Db, id: string, position: number): Promise<ListRow> {
    const { rows } = await db.query<ListRow>(
      "UPDATE lists SET position = $2 WHERE id = $1 RETURNING *",
      [id, position],
    );
    const row = rows[0];
    if (!row) throw new Error("Update returned no row");
    return row;
  },

  /** Ghi nhiều position một lúc (đánh số lại): một câu UPDATE ... FROM unnest. */
  async setPositions(db: Db, items: Sibling[]): Promise<void> {
    await db.query(
      `UPDATE lists l SET position = v.position
       FROM unnest($1::uuid[], $2::float8[]) AS v(id, position)
       WHERE l.id = v.id`,
      [items.map((i) => i.id), items.map((i) => i.position)],
    );
  },
```

**Sửa file `src/modules/lists/lists.service.ts`**

**Thay** đoạn bắt đầu bằng `import { withTransaction } from "@/db/pool";` bằng:

```ts
import { withTransaction } from "@/db/pool";
import { LimitExceededError, NotFoundError } from "@/errors";
import { LIMITS } from "@/lib/limits";
import { planInsert, positionAtEnd } from "@/lib/position";
import { requireBoardMember } from "@/modules/boards/board-access";
import { type ListRow, listsRepository } from "./lists.repository";
import type { CreateListInput, MoveListInput, UpdateListInput } from "./lists.schema";
```

Thêm ngay **sau** đoạn bắt đầu bằng `async update(id: string, userId: string, input: UpdateListInput) {`:

```ts
  /** Kéo thả list (mục 5.4). */
  async move(id: string, userId: string, input: MoveListInput) {
    const list = await getAccessible(id, userId);
    const beforeId = input.beforeListId ?? null;
    if (beforeId === id) return toDto(list); // thả vào đúng chỗ cũ: không làm gì

    return withTransaction(async (db) => {
      await listsRepository.lockBoard(db, list.board_id);
      const siblings = await listsRepository.siblings(db, list.board_id, id);
      const plan = planInsert(siblings, beforeId);
      if (!plan) throw new NotFoundError("beforeListId not found in this board");
      if (plan.renumbered) await listsRepository.setPositions(db, plan.renumbered);
      return toDto(await listsRepository.setPosition(db, id, plan.position));
    });
  },
```

**Sửa file `src/modules/lists/lists.routes.ts`**

**Thay** đoạn bắt đầu bằng `import { Router } from "express";` bằng:

```ts
import { Router } from "express";
import { currentUser, requireAuth } from "@/middleware/auth";
import { boardIdParamSchema } from "@/modules/boards/boards.schema";
import { createListSchema, idParamSchema, moveListSchema, updateListSchema } from "./lists.schema";
import { listsService } from "./lists.service";
```

Thêm ngay **sau** đoạn bắt đầu bằng `listsRouter.patch("/lists/:id", requireAuth, async (req, res) => {`:

```ts
listsRouter.post("/lists/:id/move", requireAuth, async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await listsService.move(id, currentUser(req).id, moveListSchema.parse(req.body)));
});
```

**Tạo file `tests/move.test.ts`**

```ts
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "@/db/migrate";
import { closePool, pool } from "@/db/pool";
import {
  app,
  bearer,
  boardWithLists,
  cardTitles,
  createCard,
  listTitles,
  registerUser,
} from "./helpers";

beforeAll(migrate);
afterAll(closePool);

describe("drag & drop", () => {
  it("move list: đổi thứ tự trong GET /boards/:id", async () => {
    const an = await registerUser();
    const { boardId, done, todo } = await boardWithLists(an);
    // Kéo "Done" lên trước "To Do" (lên đầu), rồi kéo "To Do" xuống cuối.
    await request(app).post(`/api/lists/${done}/move`).set(bearer(an)).send({ beforeListId: todo });
    expect(await listTitles(boardId)).toEqual(["Done", "To Do", "Doing"]);
    await request(app).post(`/api/lists/${todo}/move`).set(bearer(an)).send({});
    expect(await listTitles(boardId)).toEqual(["Done", "Doing", "To Do"]);
  });

  it("beforeListId của board khác -> 404", async () => {
    const an = await registerUser();
    const a = await boardWithLists(an);
    const b = await boardWithLists(an);
    const res = await request(app)
      .post(`/api/lists/${a.todo}/move`)
      .set(bearer(an))
      .send({ beforeListId: b.todo });
    expect(res.status).toBe(404);
  });

  it("người ngoài board không move được list -> 404", async () => {
    const an = await registerUser();
    const lan = await registerUser();
    const { todo } = await boardWithLists(an);
    const res = await request(app).post(`/api/lists/${todo}/move`).set(bearer(lan)).send({});
    expect(res.status).toBe(404);
  });

  it("kéo A vào giữa B và C: thứ tự B, A, C và chỉ A bị đổi position", async () => {
    const an = await registerUser();
    const { todo } = await boardWithLists(an);
    const a = await createCard(an, todo, "A");
    await createCard(an, todo, "B");
    const c = await createCard(an, todo, "C");
    // Thứ tự đầu: A(1024) B(2048) C(3072). Kéo A đến trước C.
    const before = await pool.query("SELECT title, position FROM cards WHERE list_id = $1", [todo]);
    const res = await request(app)
      .post(`/api/cards/${a.id}/move`)
      .set(bearer(an))
      .send({ listId: todo, beforeCardId: c.id });
    expect(res.status).toBe(200);
    expect(res.body.position).toBe(2560); // (2048 + 3072) / 2
    expect(await cardTitles(todo)).toEqual(["B", "A", "C"]);

    const after = await pool.query("SELECT title, position FROM cards WHERE list_id = $1", [todo]);
    const changed = after.rows.filter(
      (r) => before.rows.find((x) => x.title === r.title)?.position !== r.position,
    );
    expect(changed.map((r) => r.title)).toEqual(["A"]);
  });

  it("thả xuống cuối và lên đầu", async () => {
    const an = await registerUser();
    const { todo } = await boardWithLists(an);
    const a = await createCard(an, todo, "A");
    const b = await createCard(an, todo, "B");
    await createCard(an, todo, "C");
    await request(app).post(`/api/cards/${a.id}/move`).set(bearer(an)).send({ listId: todo });
    expect(await cardTitles(todo)).toEqual(["B", "C", "A"]);
    await request(app)
      .post(`/api/cards/${a.id}/move`)
      .set(bearer(an))
      .send({ listId: todo, beforeCardId: b.id });
    expect(await cardTitles(todo)).toEqual(["A", "B", "C"]);
  });

  it("kéo sang list khác cùng board", async () => {
    const an = await registerUser();
    const { todo, done } = await boardWithLists(an);
    const a = await createCard(an, todo, "A");
    const x = await createCard(an, done, "X");
    const res = await request(app)
      .post(`/api/cards/${a.id}/move`)
      .set(bearer(an))
      .send({ listId: done, beforeCardId: x.id });
    expect(res.body.listId).toBe(done);
    expect(await cardTitles(done)).toEqual(["A", "X"]);
    expect(await cardTitles(todo)).toEqual([]);
  });

  it("kéo sang list của board khác -> 404 và card không đổi", async () => {
    const an = await registerUser();
    const a = await boardWithLists(an);
    const b = await boardWithLists(an);
    const card = await createCard(an, a.todo, "A");
    const res = await request(app)
      .post(`/api/cards/${card.id}/move`)
      .set(bearer(an))
      .send({ listId: b.todo });
    expect(res.status).toBe(404);
    const after = await request(app).get(`/api/cards/${card.id}`).set(bearer(an));
    expect(after.body.listId).toBe(a.todo);
  });

  it("beforeCardId không nằm trong list đích -> 404", async () => {
    const an = await registerUser();
    const { todo, done } = await boardWithLists(an);
    const a = await createCard(an, todo, "A");
    const x = await createCard(an, done, "X");
    const res = await request(app)
      .post(`/api/cards/${a.id}/move`)
      .set(bearer(an))
      .send({ listId: todo, beforeCardId: x.id });
    expect(res.status).toBe(404);
  });

  it("chèn liên tiếp vào một khe: server đánh số lại và thứ tự vẫn đúng", async () => {
    const an = await registerUser();
    const { todo } = await boardWithLists(an);
    await createCard(an, todo, "first");
    const last = await createCard(an, todo, "last");
    const expected = ["first"];
    for (let i = 0; i < 24; i++) {
      const card = await createCard(an, todo, `n${i}`);
      const res = await request(app)
        .post(`/api/cards/${card.id}/move`)
        .set(bearer(an))
        .send({ listId: todo, beforeCardId: last.id });
      expect(res.status).toBe(200);
      expected.push(`n${i}`);
    }
    expected.push("last");
    expect(await cardTitles(todo)).toEqual(expected);
    const { rows } = await pool.query(
      "SELECT min(position) AS lo, max(position) AS hi FROM cards WHERE list_id = $1",
      [todo],
    );
    expect(rows[0].lo).toBeGreaterThan(0.001); // vị trí không bị trôi về 0
  });
});
```

**Tạo file `tests/position.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { MIN_GAP, planInsert, positionAtEnd, renumber } from "@/lib/position";

const items = (...positions: number[]) => positions.map((p, i) => ({ id: `id${i}`, position: p }));

describe("position", () => {
  it("positionAtEnd: danh sách rỗng -> 1024, ngược lại last + 1024", () => {
    expect(positionAtEnd(null)).toBe(1024);
    expect(positionAtEnd(3072)).toBe(4096);
  });

  it("renumber: 1024, 2048, 3072... giữ thứ tự", () => {
    expect(renumber(items(5, 6, 7)).map((s) => s.position)).toEqual([1024, 2048, 3072]);
  });

  it("thả xuống cuối (beforeId = null)", () => {
    expect(planInsert(items(1024, 2048), null)).toEqual({ position: 3072, renumbered: null });
    expect(planInsert([], null)).toEqual({ position: 1024, renumbered: null });
  });

  it("thả vào giữa: trung bình hai bên", () => {
    // siblings: id0=1024, id1=2048; chèn trước id1 -> (1024 + 2048) / 2
    expect(planInsert(items(1024, 2048), "id1")).toEqual({ position: 1536, renumbered: null });
  });

  it("thả lên đầu: một nửa position của phần tử đầu", () => {
    expect(planInsert(items(1024, 2048), "id0")).toEqual({ position: 512, renumbered: null });
  });

  it("beforeId không có trong danh sách -> null", () => {
    expect(planInsert(items(1024), "nope")).toBeNull();
  });

  it("khe quá chật thì đánh số lại rồi tính lại", () => {
    const tight = items(1024, 1024 + MIN_GAP); // khe = 0.001, nửa khe < MIN_GAP
    const plan = planInsert(tight, "id1");
    expect(plan?.renumbered?.map((s) => s.position)).toEqual([1024, 2048]);
    expect(plan?.position).toBe(1536);
  });

  it("chèn liên tiếp vào một khe: sớm muộn cũng đánh số lại và thứ tự vẫn đúng", () => {
    let siblings = items(1024, 2048);
    let renumberCount = 0;
    const order: string[] = [];
    for (let i = 0; i < 40; i++) {
      const plan = planInsert(siblings, "id1");
      if (!plan) throw new Error("unexpected null");
      if (plan.renumbered) {
        renumberCount++;
        siblings = plan.renumbered;
      }
      const id = `new${i}`;
      siblings = [...siblings, { id, position: plan.position }].sort(
        (a, b) => a.position - b.position,
      );
      order.push(id);
    }
    expect(renumberCount).toBeGreaterThan(0);
    // id0 đầu, id1 cuối, ở giữa là new0..new39 theo đúng thứ tự chèn.
    expect(siblings.map((s) => s.id)).toEqual(["id0", ...order, "id1"]);
  });
});
```

**Điểm cần để ý khi đối chiếu**

- `planInsert` đệ quy **đúng một lần** khi khe cạn (gọi lại trên mảng đã đánh số lại; lần đó chắc chắn đủ khe nên không lặp vô hạn).
- Trong `move` của list/card: `lockBoard`/`lockList` **trước** `siblings`, tất cả dùng `db` của transaction.
- `if (beforeId === id) return ...` xử lý "thả vào chỗ cũ".

**Chạy kiểm tra:** bản đáp án 55 test.

---

<a id="p2-b7"></a>

## Bước 7. Xem cả board

**Sửa file `src/modules/boards/boards.service.ts`**

**Thay** đoạn bắt đầu bằng `import { withTransaction } from "@/db/pool";` bằng:

```ts
import { withTransaction } from "@/db/pool";
import { ConflictError, ForbiddenError, LimitExceededError, NotFoundError } from "@/errors";
import { todayUtc } from "@/lib/dates";
import { LIMITS } from "@/lib/limits";
import { authRepository } from "@/modules/auth/auth.repository";
import { toCardSummary } from "@/modules/cards/cards.dto";
import { cardsRepository } from "@/modules/cards/cards.repository";
import { toLabelDto } from "@/modules/labels/labels.dto";
import { labelsRepository } from "@/modules/labels/labels.repository";
import { listsRepository } from "@/modules/lists/lists.repository";
import { requireBoardMember, requireBoardOwner } from "./board-access";
import {
  type BoardRow,
  type BoardWithRoleRow,
  boardsRepository,
  type MemberRow,
} from "./boards.repository";
import type { AddMemberInput, CreateBoardInput, UpdateBoardInput } from "./boards.schema";
```

**Thay** đoạn bắt đầu bằng `/** Xem một board: thông tin + thành viên (bước 7 sẽ mở rộng thành cả bảng). */` bằng:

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
      cardsRepository.listSummaries(boardId),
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

**Sửa file `src/modules/cards/cards.dto.ts`**

Thêm vào **cuối file**:

```ts
/** Một dòng từ câu SELECT "tóm tắt card" ở cards.repository. */
export interface CardSummaryRow {
  id: string;
  list_id: string;
  title: string;
  position: number;
  due_date: string | null;
  due_complete: boolean;
  label_ids: string[];
  assignee_ids: string[];
  checklist_done: number;
  checklist_total: number;
}

export function toCardSummary(c: CardSummaryRow, today: string) {
  return {
    id: c.id,
    listId: c.list_id,
    title: c.title,
    position: c.position,
    dueDate: c.due_date,
    dueComplete: c.due_complete,
    isOverdue: isOverdue(c.due_date, c.due_complete, today),
    labelIds: c.label_ids,
    assigneeIds: c.assignee_ids,
    progress: toProgress(c.checklist_done, c.checklist_total),
  };
}
```

**Sửa file `src/modules/cards/cards.repository.ts`**

**Thay** đoạn bắt đầu bằng `import { type Db, pool, query } from "@/db/pool";` bằng:

```ts
import { type Db, pool, query } from "@/db/pool";
import type { Sibling } from "@/lib/position";
import type { CardSummaryRow } from "./cards.dto";
```

Thêm ngay **sau** đoạn bắt đầu bằng `async setPositions(db: Db, items: Sibling[]): Promise<void> {`:

```ts
  // ---------- tóm tắt nhiều card (xem cả board) ----------
  /**
   * MỘT câu SQL cho mọi card của board, kèm label/assignee/tiến độ bằng subquery.
   * Số truy vấn không phụ thuộc số card => không N+1 (NFR-3). Bước 10 sẽ thêm bộ lọc.
   */
  async listSummaries(boardId: string): Promise<CardSummaryRow[]> {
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
       WHERE c.board_id = $1
       ORDER BY ls.position, c.position, c.id`,
      [boardId],
    );
    return rows;
  },
```

**Tạo file `src/modules/labels/labels.dto.ts`**

```ts
export const toLabelDto = (l: { id: string; name: string; color: string }) => ({
  id: l.id,
  name: l.name,
  color: l.color,
});
```

**Tạo file `src/modules/labels/labels.repository.ts`**

```ts
import { query } from "@/db/pool";

export interface LabelRow {
  id: string;
  board_id: string;
  name: string;
  color: string;
}

export const labelsRepository = {
  async listByBoard(boardId: string): Promise<LabelRow[]> {
    const { rows } = await query<LabelRow>(
      "SELECT * FROM labels WHERE board_id = $1 ORDER BY lower(name), id",
      [boardId],
    );
    return rows;
  },
};
```

**Sửa file `src/modules/lists/lists.repository.ts`**

Thêm ngay **sau** đoạn bắt đầu bằng `export const listsRepository = {`:

```ts
  async listByBoard(boardId: string): Promise<ListRow[]> {
    const { rows } = await query<ListRow>(
      "SELECT * FROM lists WHERE board_id = $1 ORDER BY position, id",
      [boardId],
    );
    return rows;
  },
```

**Tạo file `tests/board-view.test.ts`**

```ts
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { migrate } from "@/db/migrate";
import { closePool, pool } from "@/db/pool";
import { app, bearer, boardWithLists, createCard, getBoard, registerUser } from "./helpers";

beforeAll(migrate);
afterAll(closePool);

describe("board view", () => {
  it("GET /boards/:id trả cả bảng: list, card, label, assignee, tiến độ đúng thứ tự", async () => {
    const an = await registerUser();
    const { boardId, todo, done } = await boardWithLists(an);
    const first = await createCard(an, todo, "First", { dueDate: "2020-01-01" });
    const second = await createCard(an, todo, "Second");
    await createCard(an, done, "Shipped");
    const label = await pool.query(
      "INSERT INTO labels(board_id, name) VALUES ($1, 'bug') RETURNING id",
      [boardId],
    );
    await pool.query("INSERT INTO card_labels(card_id, label_id) VALUES ($1, $2)", [
      first.id,
      label.rows[0].id,
    ]);
    await pool.query("INSERT INTO card_assignees(card_id, user_id) VALUES ($1, $2)", [
      first.id,
      an.id,
    ]);
    await pool.query(
      "INSERT INTO checklist_items(card_id, title, is_done) VALUES ($1, 'a', true), ($1, 'b', false)",
      [first.id],
    );

    const board = await getBoard(an, boardId);
    expect(board.members).toHaveLength(1);
    expect(board.labels.map((l: { name: string }) => l.name)).toEqual(["bug"]);
    expect(board.lists.map((l: { title: string }) => l.title)).toEqual(["To Do", "Doing", "Done"]);
    const todoList = board.lists[0];
    expect(todoList.cards.map((c: { title: string }) => c.title)).toEqual(["First", "Second"]);
    expect(todoList.cards[0]).toMatchObject({
      id: first.id,
      isOverdue: true,
      labelIds: [label.rows[0].id],
      assigneeIds: [an.id],
      progress: { done: 1, total: 2, percent: 50 },
    });
    expect(todoList.cards[1]).toMatchObject({ id: second.id, progress: null, labelIds: [] });
    expect(board.lists[2].cards.map((c: { title: string }) => c.title)).toEqual(["Shipped"]);
  });

  it("thứ tự list đổi theo move (đọc qua GET /boards/:id)", async () => {
    const an = await registerUser();
    const { boardId, done, todo } = await boardWithLists(an);
    await request(app).post(`/api/lists/${done}/move`).set(bearer(an)).send({ beforeListId: todo });
    const board = await getBoard(an, boardId);
    expect(board.lists.map((l: { title: string }) => l.title)).toEqual(["Done", "To Do", "Doing"]);
  });

  it("GET /boards/:id dùng số truy vấn cố định, kể cả 20 list x 200 card", async () => {
    const an = await registerUser();
    const small = await boardWithLists(an);
    await createCard(an, small.todo);

    const big = await boardWithLists(an);
    for (let i = 0; i < 17; i++) {
      await request(app)
        .post(`/api/boards/${big.boardId}/lists`)
        .set(bearer(an))
        .send({ title: `L${i}` });
    }
    await pool.query(
      `INSERT INTO cards(board_id, list_id, title, position)
       SELECT $1, l.id, 'card ' || g, g * 1024 FROM lists l, generate_series(1, 200) g
       WHERE l.board_id = $1`,
      [big.boardId],
    );

    const spy = vi.spyOn(pool, "query");
    await getBoard(an, small.boardId);
    const smallCalls = spy.mock.calls.length;
    spy.mockClear();
    const started = performance.now();
    const full = await getBoard(an, big.boardId);
    const elapsed = performance.now() - started;
    const bigCalls = spy.mock.calls.length;
    spy.mockRestore();

    expect(full.lists).toHaveLength(20);
    expect(full.lists[0].cards).toHaveLength(200);
    expect(bigCalls).toBe(smallCalls);
    expect(elapsed).toBeLessThan(300);
  });
});
```

**Điểm cần để ý khi đối chiếu**

- `listSummaries`: một câu SQL cho mọi card; `ARRAY(SELECT ...)` và hai `count(*)::int` là phần gom thông tin phụ.
- `boardsService.get`: 5 truy vấn trong `Promise.all`; `Map` gom card theo list.

**Chạy kiểm tra:** bản đáp án 58 test.

---

[← 01: Chuẩn bị, boards](01-SETUP-BOARDS.md) · [03: Labels, checklist, lọc →](03-LABELS-CHECKLIST-FILTER.md)
