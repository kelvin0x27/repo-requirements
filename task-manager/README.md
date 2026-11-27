# Task Board — Hướng dẫn build từng bước

Phiên bản 1.0 · Đi kèm [REQUIREMENTS-TASK-MANAGER.md](REQUIREMENTS-TASK-MANAGER.md) (yêu cầu: **làm gì**) · Tài liệu này: **làm như thế nào** · Đối tượng đọc: lập trình viên mới, biết TypeScript/Express/SQL cơ bản, đã dùng Zod và JWT

Requirement nói server **phải làm gì**. Tài liệu này dẫn bạn **tự tay build** đúng thứ tự: viết cái nào trước, cái nào sau, vì sao, và ở những chỗ logic khó thì dùng thuật toán hay kỹ thuật gì.

Mã nguồn (Phần 2) đã được **chạy thật**: cứ sau mỗi bước, bản đáp án đều qua `pnpm check`, `pnpm typecheck`, `pnpm test` (riêng bước 12 thêm `pnpm build`). Số test sau từng bước: 12 (gốc), 19, 28, 32, 38, 55, 58, 66, 70, 71, 72, 106.

<a id="can-co-truoc"></a>

## Cần có trước khi bắt đầu

- **Công cụ:** Node ≥ 22, pnpm, Docker (`node -v`, `pnpm -v`, `docker compose version`); đã `pnpm install` trong repo.
- **Điểm xuất phát:** repo `mini-app-server` ở commit `84d3fad` ("init source"). Ở trạng thái này:
  - Chưa có migration `002`; `migrations/001_init.sql` có bảng `users` và bảng `courses`.
  - Có 12 test: `tests/app.test.ts` (9), `tests/errors.test.ts` (1), `tests/password.test.ts` (2).
  - Auth chỉ có `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`.
  - Có module `courses` (và bảng `courses`). **Đừng xoá**: code đáp án vẫn import `coursesRouter` trong `src/app.ts` và các schema course trong `src/docs/openapi.ts`.
  - `TRUST_PROXY` đã có sẵn trong `src/config/env.ts` và `.env.example`.
  - Chưa có file `.env`: phải `cp .env.example .env` trước khi chạy `pnpm db:migrate` hay `pnpm dev` ([Phần 0](01-SETUP-BOARDS.md#buoc-0)).

## Các file

| File | Bước | Nội dung |
| --- | --- | --- |
| [01-SETUP-BOARDS.md](01-SETUP-BOARDS.md) | 0–3 | Chuẩn bị (`.env`, DB test), migration và nền tảng, bổ sung tài khoản + helper test, boards, thành viên, cổng phân quyền |
| [02-LISTS-CARDS.md](02-LISTS-CARDS.md) | 4–7 | Lists, cards cơ bản, kéo thả (fractional indexing), xem cả board không N+1 |
| [03-LABELS-CHECKLIST-FILTER.md](03-LABELS-CHECKLIST-FILTER.md) | 8–10 | Labels + người được giao, checklist + tiến độ, lọc card |
| [04-TEST-CI-OPENAPI.md](04-TEST-CI-OPENAPI.md) | 11–12 | Test tích hợp + CI, OpenAPI + tài liệu |
| [REQUIREMENTS-TASK-MANAGER.md](REQUIREMENTS-TASK-MANAGER.md) | | Yêu cầu (bản sao từ `mini-app-server/docs`) |

**Làm theo thứ tự**, số bước đánh liên tục từ 1 đến 12 qua cả 4 file. Mỗi file có Phần 1, Lỗi hay gặp, Phần 2 như dưới đây; file 01 có thêm Phần 0 (chuẩn bị).

---

## Cách dùng tài liệu này

Mỗi file chia **hai phần lớn**, cùng đi qua các bước giống hệt nhau:

| Phần | Nội dung | Dùng khi nào |
| --- | --- | --- |
| **Phần 1: Hướng dẫn tự làm** | Mô tả làm gì, theo thứ tự nào, khái niệm gì, thuật toán/kỹ thuật gì và **vì sao chọn**. **Không có code.** | Đọc trước, rồi tự code. |
| **Phần 2: Code đáp án** | Code đầy đủ, copy chạy được, theo đúng bước ở Phần 1. | Mở **sau khi** bạn tự làm xong bước đó, để đối chiếu hoặc khi bị kẹt. |

Phần 1 nêu đúng tên mọi file, hàm, schema, route, lỗi và giới hạn mà Phần 2 dùng, cùng thứ tự xử lý bên trong từng hàm. Nếu bạn làm đúng Phần 1 thì khi so với Phần 2 chỉ còn khác ở cách viết, không khác ở tên hay logic.

Vòng lặp cho **mỗi bước**:

```mermaid
flowchart LR
    A["Đọc Phần 1 của bước N"] --> B["Tự code + tự viết test"]
    B --> C["Chạy 4 lệnh kiểm tra"]
    C -->|đỏ| B
    C -->|xanh| D["Tự review bằng checklist cuối bước"]
    D --> E["Mở Phần 2 bước N, so sánh"]
    E --> F["Commit rồi sang bước N+1"]
```

4 lệnh kiểm tra (CLAUDE.md bắt buộc pass trước khi xong việc):

```bash
pnpm check        # Biome: format + lint (pnpm check:fix để tự sửa format)
pnpm typecheck    # tsc --noEmit
pnpm test         # vitest (các test cần PostgreSQL thật, xem Bước 0)
pnpm build        # tsc + tsc-alias ra dist/  (chỉ bắt buộc ở cuối, nhưng nên chạy sớm)
```

> Gợi ý khi nhờ review: gửi cho Claude tên bước (ví dụ "review bước 6") kèm `git diff`. Checklist cuối mỗi bước ở Phần 1 là những điểm review sẽ soi.

<a id="cach-doc-phan-2"></a>

### Cách đọc Phần 2

- **Tạo file**: copy nguyên file.
- **Sửa file**: thêm/thay đúng đoạn được chỉ ra (dòng neo in trong dấu `` ` ``). Sau khi dán, chạy `pnpm check:fix` để Biome tự căn lại format.
- Các dạng chỉ dẫn sửa file:
  - "**Thay** đoạn bắt đầu bằng `X` bằng:" — xoá đoạn đó, dán khối code vào đúng chỗ. Nếu nêu hai dòng neo cách nhau dấu phẩy (ví dụ `src/app.ts`) thì thay cả hai đoạn bằng khối code.
  - "Thêm ngay **sau** đoạn bắt đầu bằng `X`:" — dán khối code ngay sau chỗ **kết thúc** đoạn đó.
  - "Thêm vào **cuối file**:" và "Thêm ngay sau khối `import` hiện có:" — đúng như tên.
- **"Đoạn" nghĩa là gì:** đoạn bắt đầu bằng `X` là đơn vị code bắt đầu tại dòng `X` và kéo dài tới hết đơn vị đó: một câu lệnh/khai báo cấp cao nhất của file (cả thân hàm, object, interface) hoặc một thành viên của object (một method như `async me(...) { ... },`), tính cả comment/JSDoc nằm sát ngay phía trên nếu dòng `X` là chính comment đó; nếu `X` là một dòng `import` thì đoạn là cả khối `import` liền nhau; nếu `X` là một khai báo chỉ dài **một dòng** (ví dụ `export type CreateCardInput = ...;` hay `export const idParamSchema = z.object({ id: z.uuid() });`) thì đoạn là cả nhóm dòng liền nhau bắt đầu từ `X`, tới dòng trống đầu tiên (vì vậy khối thay thế luôn chép lại đủ cả nhóm); trong file không phải code (`.env.example`) đoạn là các dòng liền nhau tới dòng trống đầu tiên.
- **Ngoại lệ:** "Thêm ngay sau đoạn bắt đầu bằng `export const xRepository = {`" (ví dụ `listsRepository`, `labelsRepository`) nghĩa là dán **ngay sau chính dòng đó**, tức thành method đầu tiên của object, không phải sau dấu `}` đóng object.
- Các file cùng một bước được xếp theo thứ tự nên làm: migration → lỗi/cấu hình → thư viện dùng chung → mỗi module (schema → dto → repository → service → routes) → `app.ts` → test.
- Số test là số trong bản đáp án (để bạn so, không bắt buộc khớp).

---

## Bản đồ: thứ tự build và vì sao

```mermaid
flowchart LR
    S1["1. Migration + nền"] --> S2["2. Auth bổ sung"]
    S1 --> S3["3. Boards + thành viên + quyền"]
    S2 --> S3
    S3 --> S4["4. Lists"]
    S4 --> S5["5. Cards cơ bản"]
    S5 --> S6["6. Kéo thả"]
    S6 --> S7["7. Xem cả board"]
    S7 --> S8["8. Labels + assignees"]
    S8 --> S9["9. Checklist"]
    S9 --> S10["10. Lọc card"]
    S10 --> S11["11. Test tích hợp + CI"]
    S11 --> S12["12. OpenAPI + tài liệu"]
```

Quy tắc đặt thứ tự (nên nhớ để tự quyết định khi làm dự án khác):

1. **Đi từ gốc ra ngọn.** Cái nào người khác phụ thuộc thì làm trước: bảng DB → quyền → list → card → các thứ gắn vào card. Làm ngược lại thì phải viết code giả để chờ.
2. **[Bước 3](01-SETUP-BOARDS.md#p1-b3) là móng của mọi bước sau.** Mọi service sau này đều gọi `requireBoardMember`. Sai ở đây là sai toàn bộ phân quyền, nên test quyền ở bước này phải thật kỹ.
3. **Khó nhất làm riêng, sau khi có đồ chơi để thử.** Kéo thả ([bước 6](02-LISTS-CARDS.md#p1-b6)) cần có list và card sẵn rồi mới thử được.
4. **Mỗi bước kết thúc bằng test xanh.** Không dồn test về cuối: lỗi phát hiện trễ thì khó biết do bước nào.

### Thứ tự code bên trong một module (lặp lại ở mọi bước)

Trong mỗi module viết **từ dưới lên**: `schema` (kiểu dữ liệu vào) → `dto` (nếu có: hàm thuần đổi dữ liệu ra) → `repository` (SQL) → `service` (nghiệp vụ, quyền, ném lỗi) → `routes` (HTTP) → mount vào `app.ts` → test.

Vì sao từ dưới lên? Tầng dưới không biết tầng trên tồn tại, nên viết xong là kiểm tra được ngay mà không cần HTTP. Còn tầng trên chỉ việc **ghép** các hàm đã chắc chắn. Với hàm thuần (không đụng DB, ví dụ tính position ở [bước 6](02-LISTS-CARDS.md#p1-b6)) hãy **viết test trước** (TDD): chỉ cần vài phút và bắt được hầu hết lỗi logic.

### Luồng một request (nhớ để biết mỗi tầng làm gì)

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant R as routes
    participant S as service
    participant Q as repository
    participant DB as PostgreSQL

    C->>R: PATCH /api/cards/:id (token, body)
    R->>R: requireAuth, Zod parse (params + body)
    R->>S: cardsService.update(id, userId, input)
    S->>Q: findById(id)
    Q->>DB: SELECT ... WHERE id = $1
    S->>S: requireBoardMember(card.board_id, userId)
    S->>Q: update(...)
    Q->>DB: UPDATE ... RETURNING *
    S->>Q: labelsOfCard / assigneesOfCard / listItems (toCardDetail)
    S-->>R: DTO (camelCase)
    R-->>C: 200 JSON
```

- `routes` chỉ làm việc **HTTP**: parse bằng Zod, gọi service, chọn status code. Không có `if` nghiệp vụ.
- `service` chứa **mọi quyết định**: ai được làm gì, giới hạn, ném `NotFoundError`, `ForbiddenError`... Đổi snake_case (cột DB) sang camelCase (JSON) cũng ở đây (hoặc ở file `dto` của module).
- `repository` chỉ có **SQL**. Không `if` nghiệp vụ, không ném lỗi nghiệp vụ.
- Lỗi chỉ `throw`; `error-handler.ts` mới đổi thành HTTP. Express 5 tự bắt lỗi trong `async` handler nên không cần `try/catch` hay `next(err)`.

---

## Bảng tra nhanh: kỹ thuật và thuật toán trong dự án

| Kỹ thuật | Giải quyết vấn đề gì | Giải thích ở |
| --- | --- | --- |
| Khoá ngoại + `ON DELETE CASCADE` | Xoá cha thì con tự biến mất (BR-6) | [Bước 1](01-SETUP-BOARDS.md#p1-b1) |
| Index duy nhất một phần (`WHERE role = 'owner'`) | Mỗi board đúng một owner | [Bước 1](01-SETUP-BOARDS.md#p1-b1) |
| Index duy nhất trên biểu thức (`lower(name)`) | Tên label không trùng, không phân biệt hoa thường | [Bước 1](01-SETUP-BOARDS.md#p1-b1) |
| Parser kiểu `DATE` của `pg` | Tránh lệch ngày do múi giờ | [Bước 1](01-SETUP-BOARDS.md#p1-b1) |
| Interface `Db` (pool hoặc client transaction) | Một hàm repository dùng được cả trong lẫn ngoài transaction | [Bước 1](01-SETUP-BOARDS.md#p1-b1), [3](01-SETUP-BOARDS.md#p1-b3) |
| Test độc lập bằng dữ liệu ngẫu nhiên | Test chạy song song, không cần dọn DB | [Bước 2](01-SETUP-BOARDS.md#p1-b2) |
| 404 thay vì 403 (che giấu sự tồn tại) | Không lộ board nào tồn tại (BR-1) | [Bước 3](01-SETUP-BOARDS.md#p1-b3) |
| Transaction | Tạo board = 3 việc, hoặc cả ba hoặc không gì cả | [Bước 3](01-SETUP-BOARDS.md#p1-b3) |
| Bắt lỗi unique violation (`23505`) | Chống race "kiểm tra rồi mới chèn" | [Bước 3](01-SETUP-BOARDS.md#p1-b3), [8](03-LABELS-CHECKLIST-FILTER.md#p1-b8) |
| Khoá dòng `FOR NO KEY UPDATE` | Chống hai request cùng vượt giới hạn / cùng đọc rồi ghi thứ tự | [Bước 4](02-LISTS-CARDS.md#p1-b4), [5](02-LISTS-CARDS.md#p1-b5), [6](02-LISTS-CARDS.md#p1-b6) |
| Giá trị suy ra thay vì lưu (`isOverdue`) | Không bao giờ lệch dữ liệu | [Bước 5](02-LISTS-CARDS.md#p1-b5) |
| Trường ba trạng thái (vắng / `null` / có giá trị) | Phân biệt "không sửa" và "xoá" | [Bước 5](02-LISTS-CARDS.md#p1-b5) |
| **Fractional indexing** (position số thực) | Kéo thả chỉ ghi một dòng | **[Bước 6](02-LISTS-CARDS.md#p1-b6)** |
| Đánh số lại có ngưỡng | Khi khoảng trống cạn | **[Bước 6](02-LISTS-CARDS.md#p1-b6)** |
| Bulk update bằng `unnest` | Ghi N dòng bằng một câu SQL | [Bước 6](02-LISTS-CARDS.md#p1-b6) |
| Số truy vấn cố định, tránh **N+1** | Mở board nhanh dù nhiều card | **[Bước 7](02-LISTS-CARDS.md#p1-b7)** |
| Subquery `ARRAY(...)` thay cho JOIN + GROUP BY | Gom nhiều-nhiều không bị nhân dòng | [Bước 7](02-LISTS-CARDS.md#p1-b7) |
| Idempotent bằng `ON CONFLICT DO NOTHING` | Gắn hai lần vẫn một lần (BR-12) | [Bước 8](03-LABELS-CHECKLIST-FILTER.md#p1-b8) |
| Bộ dựng `WHERE` động có tham số | Lọc linh hoạt mà vẫn chống SQL injection | **[Bước 10](03-LABELS-CHECKLIST-FILTER.md#p1-b10)** |
| `EXISTS` cho quan hệ nhiều-nhiều | Lọc không bị trùng dòng | [Bước 10](03-LABELS-CHECKLIST-FILTER.md#p1-b10) |

---

<a id="thu-nhanh"></a>

## Thử nhanh sau khi xong bước 12

`pnpm dev`, mở `http://localhost:3000/docs`. Hoặc dùng curl:

```bash
# đăng ký, lấy token
TOKEN=$(curl -s -X POST localhost:3000/api/auth/register -H 'content-type: application/json' \
  -d '{"email":"an@x.com","password":"password123","name":"An"}' | jq -r .token)

# tạo board (tự có 3 list To Do / Doing / Done)
BOARD=$(curl -s -X POST localhost:3000/api/boards -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"title":"Sprint 1"}' | jq -r .id)

# xem cả bảng
curl -s localhost:3000/api/boards/$BOARD -H "authorization: Bearer $TOKEN" | jq
```

---

<a id="phu-luc-a"></a>

## Phụ lục A. Tự review cuối cùng

Sau bước 12, đọc lại toàn bộ diff với danh sách này:

**Bảo mật và phân quyền**

- [ ] Mọi service chạm dữ liệu board đều gọi `requireBoardMember`/`requireBoardOwner`/`getAccessible` trước (NFR-2).
- [ ] Người ngoài board **luôn 404** (BR-1), member làm việc owner-only **luôn 403** (BR-2).
- [ ] Không có SQL nối chuỗi với dữ liệu người dùng; mọi giá trị đi qua `$n`.
- [ ] Không có `req.user!`; dùng `currentUser(req)`.

**Đúng đắn dữ liệu**

- [ ] Thao tác ghi nhiều dòng nằm trong transaction (tạo board, thêm thành viên, xoá thành viên, đánh số lại position, chèn list/card có kiểm tra giới hạn).
- [ ] Mọi chỗ trong transaction dùng `db` (client), không lỡ dùng `pool`.
- [ ] Ràng buộc nằm ở DB (unique, FK, check) và code chỉ dịch lỗi `23505` sang 409.
- [ ] `cards.board_id` luôn bằng `lists.board_id` của list chứa nó.

**Quy ước dự án (CLAUDE.md)**

- [ ] Mỗi module đủ 4 tầng; SQL chỉ ở `repository`.
- [ ] Import nội bộ không có `.js`; cùng thư mục `./x`, ra ngoài `@/...`.
- [ ] Lỗi ném bằng lớp trong `errors.ts`; chỉ `error-handler.ts` đổi sang HTTP.
- [ ] Biến môi trường mới có ở `env.ts` **và** `.env.example`.
- [ ] Không sửa `001_init.sql`.
- [ ] Mọi route trong `openapi.ts` và có test.

**Hiệu năng**

- [ ] `GET /boards/:id` có số truy vấn cố định (có test).
- [ ] Kéo thả chỉ ghi một dòng, trừ khi đánh số lại.
