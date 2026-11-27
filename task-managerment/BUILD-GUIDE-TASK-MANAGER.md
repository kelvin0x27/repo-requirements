# Task Board — Hướng dẫn build từng bước

Phiên bản 1.0 · Đi kèm [REQUIREMENTS-TASK-MANAGER.md](REQUIREMENTS-TASK-MANAGER.md) (yêu cầu: **làm gì**) · Tài liệu này: **làm như thế nào** · Đối tượng đọc: lập trình viên mới, biết TypeScript/Express/SQL cơ bản, đã dùng Zod và JWT

Requirement nói server **phải làm gì**. Tài liệu này dẫn bạn **tự tay build** đúng thứ tự: viết cái nào trước, cái nào sau, vì sao, và ở những chỗ logic khó thì dùng thuật toán hay kỹ thuật gì.

Mã nguồn (Phần 2) đã được **chạy thật**: cứ sau mỗi bước, bản đáp án đều qua `pnpm check`, `pnpm typecheck`, `pnpm test` (riêng bước 12 thêm `pnpm build`).

---

## Cách dùng tài liệu này

Tài liệu chia **hai phần lớn**, cùng đi qua 12 bước giống hệt nhau:

| Phần | Nội dung | Dùng khi nào |
| --- | --- | --- |
| **Phần 1: Hướng dẫn tự làm** | Mô tả làm gì, theo thứ tự nào, khái niệm gì, thuật toán/kỹ thuật gì và **vì sao chọn**. **Không có code.** | Đọc trước, rồi tự code. |
| **Phần 2: Code đáp án** | Code đầy đủ, copy chạy được, theo đúng bước ở Phần 1. | Mở **sau khi** bạn tự làm xong bước đó, để đối chiếu hoặc khi bị kẹt. |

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

---

## Bước 0. Chuẩn bị (làm một lần)

1. **Bật PostgreSQL.** `docker compose up -d db` (service `db` trong `docker-compose.yml`).
2. **Tạo database riêng cho test.** Test ghi dữ liệu thật vào DB, nên tuyệt đối không dùng chung với DB dev (`app`):

   ```bash
   docker compose exec db psql -U app -d app -c "CREATE DATABASE app_test;"
   ```

   `vitest.config.mts` đã trỏ sẵn tới `postgres://app:app@localhost:5432/app_test`. Mỗi file test tự chạy migration khi bắt đầu (`beforeAll(migrate)`), nên không cần làm gì thêm.
3. **Tạo nhánh làm việc:** `git switch -c feature/task-board`.
4. **Chạy 3 lệnh nền** (`check`, `typecheck`, `test`) và chắc chắn đang xanh. Có 12 test sẵn. Nếu đỏ từ đầu thì sửa trước, đừng cộng thêm lỗi mới lên.
5. **Đọc nhanh** requirement mục 3 (dữ liệu), 4 (quy tắc nghiệp vụ BR-1..17) và 5 (luồng). Tài liệu này sẽ trích dẫn `BR-x` và mục `5.x` liên tục.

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
2. **Bước 3 là móng của mọi bước sau.** Mọi service sau này đều gọi `requireBoardMember`. Sai ở đây là sai toàn bộ phân quyền, nên test quyền ở bước này phải thật kỹ.
3. **Khó nhất làm riêng, sau khi có đồ chơi để thử.** Kéo thả (bước 6) cần có list và card sẵn rồi mới thử được.
4. **Mỗi bước kết thúc bằng test xanh.** Không dồn test về cuối: lỗi phát hiện trễ thì khó biết do bước nào.

### Thứ tự code bên trong một module (lặp lại ở mọi bước)

Trong mỗi module viết **từ dưới lên**: `schema` (kiểu dữ liệu vào) → `repository` (SQL) → `service` (nghiệp vụ, quyền, ném lỗi) → `routes` (HTTP) → mount vào `app.ts` → test.

Vì sao từ dưới lên? Tầng dưới không biết tầng trên tồn tại, nên viết xong là kiểm tra được ngay mà không cần HTTP. Còn tầng trên chỉ việc **ghép** các hàm đã chắc chắn. Với hàm thuần (không đụng DB, ví dụ tính position ở bước 6) hãy **viết test trước** (TDD): chỉ cần vài phút và bắt được hầu hết lỗi logic.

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
    S-->>R: DTO (camelCase)
    R-->>C: 200 JSON
```

- `routes` chỉ làm việc **HTTP**: parse bằng Zod, gọi service, chọn status code. Không có `if` nghiệp vụ.
- `service` chứa **mọi quyết định**: ai được làm gì, giới hạn, ném `NotFoundError`, `ForbiddenError`... Đổi snake_case (cột DB) sang camelCase (JSON) cũng ở đây.
- `repository` chỉ có **SQL**. Không `if` nghiệp vụ, không ném lỗi nghiệp vụ.
- Lỗi chỉ `throw`; `error-handler.ts` mới đổi thành HTTP. Express 5 tự bắt lỗi trong `async` handler nên không cần `try/catch` hay `next(err)`.

---

## Bảng tra nhanh: kỹ thuật và thuật toán trong dự án

| Kỹ thuật | Giải quyết vấn đề gì | Giải thích ở |
| --- | --- | --- |
| Khoá ngoại + `ON DELETE CASCADE` | Xoá cha thì con tự biến mất (BR-6) | Bước 1 |
| Index duy nhất một phần (`WHERE role = 'owner'`) | Mỗi board đúng một owner | Bước 1 |
| Index duy nhất trên biểu thức (`lower(name)`) | Tên label không trùng, không phân biệt hoa thường | Bước 1 |
| Parser kiểu `DATE` của `pg` | Tránh lệch ngày do múi giờ | Bước 1 |
| Interface `Db` (pool hoặc client transaction) | Một hàm repository dùng được cả trong lẫn ngoài transaction | Bước 1, 3 |
| Test độc lập bằng dữ liệu ngẫu nhiên | Test chạy song song, không cần dọn DB | Bước 2 |
| 404 thay vì 403 (che giấu sự tồn tại) | Không lộ board nào tồn tại (BR-1) | Bước 3 |
| Transaction | Tạo board = 3 việc, hoặc cả ba hoặc không gì cả | Bước 3 |
| Bắt lỗi unique violation (`23505`) | Chống race "kiểm tra rồi mới chèn" | Bước 3, 8 |
| Khoá dòng `FOR NO KEY UPDATE` | Chống hai request cùng vượt giới hạn / cùng đọc rồi ghi thứ tự | Bước 4, 6 |
| Giá trị suy ra thay vì lưu (`isOverdue`) | Không bao giờ lệch dữ liệu | Bước 5 |
| Trường ba trạng thái (vắng / `null` / có giá trị) | Phân biệt "không sửa" và "xoá" | Bước 5 |
| **Fractional indexing** (position số thực) | Kéo thả chỉ ghi một dòng | **Bước 6** |
| Đánh số lại có ngưỡng | Khi khoảng trống cạn | **Bước 6** |
| Bulk update bằng `unnest` | Ghi N dòng bằng một câu SQL | Bước 6 |
| Số truy vấn cố định, tránh **N+1** | Mở board nhanh dù nhiều card | **Bước 7** |
| Subquery `ARRAY(...)` thay cho JOIN + GROUP BY | Gom nhiều-nhiều không bị nhân dòng | Bước 7 |
| Idempotent bằng `ON CONFLICT DO NOTHING` | Gắn hai lần vẫn một lần (BR-12) | Bước 8 |
| Bộ dựng `WHERE` động có tham số | Lọc linh hoạt mà vẫn chống SQL injection | **Bước 10** |
| `EXISTS` cho quan hệ nhiều-nhiều | Lọc không bị trùng dòng | Bước 10 |

---

# PHẦN 1. HƯỚNG DẪN TỰ LÀM (không code)

Mỗi bước gồm: **Mục tiêu** → **Làm theo thứ tự** → **Khái niệm** → **Kỹ thuật/thuật toán** (hộp riêng) → **Cạm bẫy** → **Tự kiểm tra** (checklist review).

---

## Bước 1. Migration và nền tảng

**Mục tiêu.** Database có đủ 8 bảng mới; code có sẵn những viên gạch nhỏ mà các bước sau dùng: lỗi `LimitExceededError`, kiểu `Db`, bảng hằng số giới hạn, và cấu hình để test không bị rate limit chặn.

**Làm theo thứ tự**

1. Viết `migrations/002_task_board.sql` theo requirement 3.2. Tạo bảng **cha trước, con sau** (`boards` → `board_members` → `lists` → `cards` → `labels` → `card_labels` → `card_assignees` → `checklist_items`) vì khoá ngoại chỉ trỏ được vào bảng đã tồn tại. Thêm index theo danh sách cuối mục 3.2.
2. Thêm `LimitExceededError` vào `src/errors.ts` (409, code `LIMIT_EXCEEDED`), theo khuôn các lỗi có sẵn.
3. Sửa `src/db/pool.ts`: (a) khai báo kiểu `Db`, (b) cấu hình parser cho cột `DATE`.
4. Thêm biến môi trường `AUTH_RATE_LIMIT_MAX` (mặc định 20) vào `src/config/env.ts` **và** `.env.example`, dùng nó trong `auth.routes.ts` thay cho số 20 cứng; ghi giá trị lớn cho test trong `vitest.config.mts`.
5. Tạo `src/lib/limits.ts` gom mọi giới hạn BR-9 vào một chỗ.

**Khái niệm cần nắm**

- **Migration chỉ tiến.** `001_init.sql` đã chạy thì không bao giờ sửa; thay đổi mới luôn là file `00N` mới. Runner của dự án (`migrate.ts`) chạy mỗi file đúng một lần theo thứ tự tên.
- **Khoá ngoại (FK)** bảo đảm chỉ trỏ tới bản ghi có thật. **`ON DELETE CASCADE`** nghĩa là xoá dòng cha thì DB tự xoá các dòng con. Nhờ vậy BR-6 ("xoá board xoá hết list, card...") nằm ở DB chứ không phải ở một vòng lặp trong code, không thể quên.
- **PK ghép** `(card_id, label_id)` ở bảng nối: chặn nối trùng một cặp hai lần.
- **Vì sao `cards` có cả `board_id` lẫn `list_id`?** `list_id` đã suy ra được board, nhưng lưu thêm `board_id` để kiểm tra quyền (và lọc theo board) không cần JOIN sang `lists`. Đánh đổi: dữ liệu có hai nơi, nên service phải giữ chúng khớp nhau (list đích luôn cùng board, xem bước 6).

> **Kỹ thuật: index duy nhất MỘT PHẦN (partial unique index)**
> - *Vấn đề:* mỗi board có nhiều dòng trong `board_members`, nhưng chỉ **một** dòng có `role = 'owner'`. Ràng buộc `UNIQUE(board_id, role)` sai vì sẽ cấm luôn hai `member`.
> - *Cách làm:* `CREATE UNIQUE INDEX ... ON board_members(board_id) WHERE role = 'owner'`. Chỉ các dòng thoả `WHERE` mới bị tính vào tính duy nhất.
> - *Vì sao:* luật "một owner" được **DB** bảo đảm, kể cả khi sau này có code khác chèn dữ liệu và quên kiểm tra.

> **Kỹ thuật: index duy nhất trên BIỂU THỨC**
> - *Vấn đề:* "Bug" và "bug" phải bị coi là trùng (BR-13).
> - *Cách làm:* `CREATE UNIQUE INDEX ... ON labels(board_id, lower(name))`. Index lưu giá trị đã `lower()`, nên so sánh không phân biệt hoa thường.
> - *Cách khác:* kiểm tra bằng `SELECT` trước khi chèn. **Sai** vì hai request đồng thời cùng thấy "chưa có" rồi cùng chèn (race condition). Index chặn được ở cả trường hợp đó, đây là nguyên tắc chung: *để database giữ ràng buộc, code chỉ dịch lỗi của nó sang lỗi HTTP*.

> **Kỹ thuật: cột `DATE` trong thư viện `pg`**
> - *Cạm bẫy:* mặc định `pg` đổi `DATE` thành đối tượng `Date` ở **múi giờ của máy chạy server**. Server ở UTC+7 có thể trả `"2026-11-09"` thành ngày 8 hoặc 9 tuỳ lúc. `dueDate` là *ngày lịch*, không phải thời điểm.
> - *Cách làm:* đăng ký một parser cho kiểu `DATE` để giữ nguyên chuỗi `YYYY-MM-DD`. Toàn dự án chỉ dùng chuỗi này (khớp quy ước UTC của requirement).

> **Kỹ thuật: interface `Db` dùng chung cho pool và transaction**
> - *Vấn đề:* trong transaction mọi câu SQL phải đi qua **cùng một connection** (`client`), còn ngoài transaction thì dùng `pool`. Không muốn viết mỗi hàm repository hai bản.
> - *Cách làm:* khai báo `interface Db { query(...) }`; cả `pool` lẫn `client` đều thoả. Hàm repository nhận `db: Db` (hoặc mặc định `pool`). Service quyết định chạy trong transaction hay không bằng cách truyền `client` của `withTransaction`.

> **Kỹ thuật: vì sao rate limit phải cấu hình được**
> Bộ giới hạn đăng ký/đăng nhập 20 lần mỗi 15 phút mỗi IP. Test đăng ký hàng chục user từ cùng một IP sẽ bị 429. Đưa số này vào `env` (đúng quy ước CLAUDE.md: biến môi trường qua `env.ts` và `.env.example`) rồi cho test giá trị lớn, thay vì viết `if (test)` rải rác trong code.

**Cạm bẫy**

- Quên `NOT NULL`/`DEFAULT`: `description` mặc định `''` chứ không phải `NULL`; `due_complete` mặc định `false`.
- `position` phải là `DOUBLE PRECISION` (số thực). Nếu chọn `INTEGER` thì thuật toán bước 6 không chạy được; nếu chọn `NUMERIC` thì `pg` trả về **chuỗi** chứ không phải số.
- Đừng sửa `001_init.sql`.

**Tự kiểm tra (review)**

- [ ] Mọi FK đều có `ON DELETE CASCADE` đúng như bảng 3.2.
- [ ] Đủ 7 index ở cuối 3.2, cộng index duy nhất của `board_members` và `labels`.
- [ ] `.env.example` và `env.ts` cùng có `AUTH_RATE_LIMIT_MAX`.
- [ ] `pnpm test` vẫn xanh (12 test cũ).
- [ ] Migration chạy được trên DB test và tạo đủ bảng (biến môi trường đặt ngoài lệnh được ưu tiên hơn `.env`):
  - *Cách 1 (từ máy host)*: `DATABASE_URL=postgres://app:app@localhost:5432/app_test pnpm db:migrate` (với DB dev thì chỉ cần `pnpm db:migrate`).
  - *Cách 2 (trong container Docker)*: `docker compose exec api pnpm db:migrate` hoặc `docker compose restart api`.
  - Kiểm tra bảng: `docker compose exec db psql -U app -d app_test -c "\dt"`.

---

## Bước 2. Bổ sung tài khoản

**Mục tiêu.** `PATCH /api/auth/me` (đổi tên) và `PATCH /api/auth/me/password` (đổi mật khẩu). Đồng thời dựng bộ **helper test** dùng cho mọi bước sau.

**Làm theo thứ tự**

1. `auth.schema.ts`: `updateMeSchema` (name) và `changePasswordSchema` (`currentPassword`, `newPassword`), kèm kiểm tra "mật khẩu mới phải khác mật khẩu cũ".
2. `auth.repository.ts`: hai hàm `updateName`, `updatePasswordHash`.
3. `auth.service.ts`: `updateMe`, `changePassword`.
4. `auth.routes.ts`: hai route (đều cần `requireAuth`).
5. `tests/helpers.ts`: các hàm dựng dữ liệu cho test (đăng ký user, tạo board...). Bước này chỉ cần `registerUser`, nhưng bản đáp án viết sẵn cả bộ để các bước sau dùng.
6. `tests/auth.test.ts`.

**Khái niệm cần nắm**

- **Xác thực (authentication)** = bạn là ai (JWT). **Phân quyền (authorization)** = bạn được làm gì (bước 3).
- Đổi mật khẩu **bắt buộc** nhập mật khẩu hiện tại: nếu ai đó mượn được token của bạn thì vẫn không đổi được mật khẩu. Sai mật khẩu hiện tại trả **401** (đã có `UnauthorizedError`), không phải 403.
- Response thành công của đổi mật khẩu là **204 No Content** (không có body).
- JWT là *stateless*: đổi mật khẩu **không** vô hiệu hoá token cũ (BR-16). Đây là chấp nhận có chủ đích ở v1.

> **Kỹ thuật: kiểm tra chéo hai field bằng Zod `.refine`**
> `newPassword` phải khác `currentPassword` là điều kiện liên quan **hai field**, nên không viết được trong schema của từng field. Dùng `.refine((v) => ..., { path: ["newPassword"], message })` ở cấp object. `path` quyết định lỗi 422 gắn vào field nào trong `details`.

> **Kỹ thuật: test độc lập bằng dữ liệu ngẫu nhiên**
> - *Vấn đề:* test ghi vào DB thật. Nếu dùng email cố định thì lần chạy thứ hai sẽ đụng dữ liệu lần đầu; nếu dọn bằng `TRUNCATE` thì các file test chạy song song sẽ xoá dữ liệu của nhau.
> - *Cách làm:* mỗi test tự tạo user với email là UUID ngẫu nhiên và tự tạo board riêng. Không test nào nhìn thấy dữ liệu của test khác, nên không cần dọn dẹp và chạy song song an toàn.

**Cạm bẫy**

- Đừng trả `password_hash` ra ngoài (AUTH-8): service luôn đi qua hàm `toPublic`.
- Quên rằng `PATCH` chỉ có 1 field `name` bắt buộc ở đây; body rỗng phải là 422 (do `name` thiếu).

**Tự kiểm tra (review)**

- [ ] Sai `currentPassword` → 401 **và mật khẩu không đổi** (test đăng nhập lại bằng mật khẩu cũ).
- [ ] Đúng → 204; đăng nhập bằng mật khẩu mới được.
- [ ] Mật khẩu mới trùng cũ → 422.
- [ ] Không có chỗ nào log mật khẩu.

---

## Bước 3. Boards, thành viên và cổng phân quyền

**Mục tiêu.** CRUD board, quản lý thành viên, và hàm `requireBoardMember` mà **mọi bước sau** sẽ gọi. Đây là bước quan trọng nhất về bảo mật.

**Làm theo thứ tự**

1. `lib/position.ts`: chỉ cần hằng `POSITION_STEP = 1024` (bước 4, 6 sẽ thêm hàm).
2. `boards.schema.ts`: param `id`, `createBoardSchema`, `updateBoardSchema`, `addMemberSchema`.
3. `boards.repository.ts`: SQL cho board, thành viên, ba list mặc định, đếm.
4. `board-access.ts`: `requireBoardMember`, `requireBoardOwner`.
5. `boards.service.ts`: `create` (transaction), `list`, `get` (bản đơn giản), `update`, `remove`, `listMembers`, `addMember`, `removeMember`.
6. `boards.routes.ts` rồi mount vào `app.ts`.
7. `tests/boards.test.ts`: đủ ma trận quyền 2.1.

**Khái niệm cần nắm**

- **Che giấu sự tồn tại (BR-1).** Người không phải thành viên nhận **404** chứ không phải 403. Nếu trả 403 thì kẻ lạ biết "board này có tồn tại". Resource không tồn tại cũng 404 nên hai trường hợp không phân biệt được.
- **Một cổng duy nhất.** Mọi service gọi `requireBoardMember(boardId, userId)` đầu tiên. Quên gọi ở một route = lỗ hổng. Vì thế nó nằm ở một hàm dùng chung chứ không viết lặp.
- **Vai trò.** `owner` quản trị board; `member` làm việc với list/card/label. `requireBoardOwner` = `requireBoardMember` + kiểm tra role (member bị **403**: họ đã biết board tồn tại nên 403 là đúng).

> **Kỹ thuật: transaction (BR-3, NFR-4)**
> - *Vấn đề:* tạo board gồm 3 việc: INSERT board, INSERT owner, INSERT 3 list. Nếu việc thứ hai lỗi thì còn lại một board mồ côi không ai sở hữu.
> - *Cách làm:* `withTransaction(async (db) => {...})`: `BEGIN` → chạy → `COMMIT`; có lỗi thì `ROLLBACK` tất cả. **Mọi** câu SQL trong đó phải dùng `db` (client của transaction), nếu lỡ dùng `pool` thì câu đó chạy ngoài transaction.
> - *Quy tắc:* thao tác ghi **nhiều dòng/nhiều bảng** thì dùng transaction; ghi một dòng thì không cần.

> **Kỹ thuật: tạo 3 list bằng một câu INSERT**
> `INSERT ... SELECT ... FROM unnest($2::text[]) WITH ORDINALITY AS t(title, ord)` biến một mảng `['To Do','Doing','Done']` thành 3 dòng kèm số thứ tự 1,2,3; nhân với 1024 ra position 1024/2048/3072. Một lần gọi DB thay vì ba.

> **Kỹ thuật: "kiểm tra rồi mới chèn" luôn có race**
> - *Ví dụ:* thêm thành viên: kiểm tra "đã là thành viên chưa" rồi mới INSERT. Hai request cùng lúc cùng thấy "chưa" rồi cùng chèn.
> - *Cách làm:* vẫn kiểm tra trước (để trả lỗi sớm, rõ ràng) **và** bắt lỗi `unique violation` (mã Postgres `23505`) từ PK `(board_id, user_id)` rồi đổi thành 409. PK mới là hàng rào thật; việc kiểm tra trước chỉ để thân thiện.

> **Kỹ thuật: thứ tự kiểm tra khi xoá thành viên (mục 5.6)**
> Bốn điều kiện phải xét **theo đúng thứ tự** thì mã lỗi mới đúng:
> 1. Người gọi không phải thành viên → 404.
> 2. Người gọi xoá *người khác* mà không phải owner → 403.
> 3. Người bị xoá không ở trong board → 404.
> 4. Người bị xoá là owner → 403 (owner không rời được).
>
> Xoá xong còn phải bỏ giao việc (`card_assignees`) của người đó **trong board này** (BR-5), cả hai bước nằm trong một transaction.

> **Cạm bẫy Zod: `.partial()` kết hợp `.default()`**
> Nếu viết `createSchema.partial()` cho PATCH trong khi `description` có `.default("")`, Zod vẫn **điền `""`** cho field vắng mặt, tức PATCH `{title}` sẽ âm thầm xoá mô tả cũ. (Module `courses` có sẵn đang mắc đúng lỗi này.) Cách tránh: viết schema update riêng, mọi field là `.optional()` và **không** `.default()`.

**Cạm bẫy**

- `board_members.role` phải khớp kiểu `Role` trong TypeScript (`"owner" | "member"`).
- `memberCount` trong danh sách board: dùng subquery đếm, đừng lấy cả danh sách thành viên rồi đếm trong JS.
- Giới hạn BR-9: 50 board mỗi user (khi tạo board **và** khi bị thêm vào board), 20 thành viên mỗi board.
- `GET /boards/:id` ở bước này chỉ trả thông tin + thành viên. Bước 7 mới mở rộng thành cả bảng.

**Tự kiểm tra (review)**

- [ ] Có **test cho cả ba vai** ở mọi hành động trong ma trận 2.1: non-member (404), member (403 hoặc OK), owner (OK).
- [ ] Tạo board thất bại giữa chừng thì không còn board mồ côi (đọc lại code: mọi SQL trong `withTransaction` dùng `db`).
- [ ] Owner không rời được (403); member tự rời được (204) và board biến mất khỏi danh sách của họ.
- [ ] Không có câu SQL nối chuỗi với dữ liệu người dùng.
- [ ] `PATCH` board chỉ đổi field được gửi.

---

## Bước 4. Lists

**Mục tiêu.** Tạo, đổi tên, xoá list; list mới nằm cuối board; tối đa 20 list mỗi board.

**Làm theo thứ tự**

1. `lib/position.ts`: thêm `positionAtEnd(last)`: `last + 1024`, hoặc `1024` nếu chưa có phần tử nào.
2. `lists.schema.ts` (param `id`, `title`).
3. `lists.repository.ts`: `findById`, `lockBoard`, `count`, `lastPosition`, `create`, `updateTitle`, `remove`.
4. `lists.service.ts` và `lists.routes.ts`, mount vào `app.ts`.
5. `tests/lists.test.ts`.

**Khái niệm cần nắm**

- **Mẫu "lấy resource → kiểm tra quyền trên board của nó" (mục 5.2).** Route chỉ có `listId`, không có `boardId`. Service lấy list, đọc `list.board_id`, rồi gọi `requireBoardMember(list.board_id, userId)`. Không có list, hoặc có nhưng không phải thành viên đều cho **cùng một lỗi 404**. Đặt mẫu này vào hàm `getAccessible(id, userId)` để các hàm service dùng lại (bước 5, 8, 9 cũng làm vậy).
- **Nguyên tắc NFR-2:** không bao giờ lấy resource chỉ bằng ID rồi trả về mà chưa kiểm tra thành viên.
- **Position mới luôn ở cuối** vì sắp xếp theo `position` tăng dần.

> **Kỹ thuật: khoá dòng để "đếm rồi chèn" không bị chen**
> - *Vấn đề:* kiểm tra giới hạn là `count(*) >= 20` rồi INSERT. Hai request đồng thời cùng đếm ra 19 và cùng chèn, thành 21 list. Tương tự `max(position) + 1024`: hai request cùng đọc cùng một max, chèn hai list **trùng position**.
> - *Cách làm:* trong transaction, chạy `SELECT 1 FROM boards WHERE id = $1 FOR NO KEY UPDATE` trước. Dòng board bị khoá đến hết transaction, request thứ hai phải **xếp hàng** chờ, đến lượt nó thì đã thấy list của request đầu.
> - *Vì sao `NO KEY UPDATE` mà không `UPDATE`:* INSERT một list (có khoá ngoại tới board) cần giữ khoá yếu `KEY SHARE` trên dòng board. `FOR UPDATE` xung đột với nó và sẽ chặn cả những lần chèn mà ta không muốn chặn. `FOR NO KEY UPDATE` thì không xung đột với `KEY SHARE`, nhưng vẫn loại trừ nhau giữa các transaction khoá cùng cách.
> - *Cách khác:* `SERIALIZABLE` isolation (đơn giản hơn về ý tưởng nhưng phải tự thử lại khi bị abort), hoặc ràng buộc ở DB (không diễn tả được "tối đa 20" bằng constraint thường).

**Cạm bẫy**

- Khoá phải lấy **trong cùng transaction** với `count` và `INSERT`, và nhớ dùng `db` cho cả ba.
- `updateListSchema` và `createListSchema` giống nhau (chỉ có `title`) nên dùng lại được.

**Tự kiểm tra (review)**

- [ ] List thứ 21 → 409 `LIMIT_EXCEEDED`.
- [ ] Người ngoài board sửa/xoá list → 404 (không phải 403).
- [ ] Xoá list không có đoạn code xoá card thủ công (cascade ở DB lo).
- [ ] Mọi service gọi `getAccessible`/`requireBoardMember` **trước** khi chạm dữ liệu.

---

## Bước 5. Cards cơ bản

**Mục tiêu.** Tạo, xem, sửa, xoá card; `dueDate`, `dueComplete`, `isOverdue`; tối đa 200 card mỗi list.

**Làm theo thứ tự**

1. `lib/dates.ts`: `todayUtc()`.
2. `cards.schema.ts`: `createCardSchema`, `updateCardSchema`.
3. `cards.dto.ts`: hàm thuần `isOverdue`, `toProgress`.
4. `cards.repository.ts`: các hàm card, cộng ba hàm đọc dùng cho card đầy đủ (`labelsOfCard`, `assigneesOfCard`, `listItems`).
5. `cards.service.ts`: `create`, `get`, `update`, `remove`, hàm dựng card đầy đủ `toCardDetail`, hàm `getAccessible`.
6. `cards.routes.ts`, mount vào `app.ts`.
7. `tests/cards.test.ts`.

**Khái niệm cần nắm**

- **Giá trị suy ra thay vì lưu (BR-10).** `isOverdue = dueDate < hôm nay AND NOT dueComplete`. Nếu lưu thành cột thì ngày qua đi, dữ liệu tự sai mà không ai cập nhật. Tính khi trả response thì luôn đúng.
- **So sánh ngày bằng chuỗi.** `YYYY-MM-DD` có tính chất: so sánh chuỗi theo thứ tự chữ cái = so sánh ngày. Nên `dueDate < today` là phép so sánh chuỗi bình thường, không cần `Date`.
- **Hôm nay = ngày UTC** (`new Date().toISOString().slice(0, 10)`), không phải giờ máy.
- **Card đầy đủ** ghép từ 4 nguồn (card, label, assignee, checklist). Ba truy vấn phụ độc lập nhau nên chạy song song bằng `Promise.all`.
- `cards.board_id` **luôn lấy từ list** (`list.board_id`), không nhận từ client.

> **Kỹ thuật: PATCH "đọc rồi ghi" và trường ba trạng thái**
> - *Ba trạng thái:* với `dueDate`, **vắng mặt** nghĩa là "đừng đụng vào", `null` nghĩa là "xoá hạn", chuỗi nghĩa là "đặt hạn". Trong Zod: `z.iso.date().nullable().optional()`. `undefined` ≠ `null`, nên trong service phải so `!== undefined` chứ không dùng `??` (vì `??` coi `null` như vắng mặt và sẽ không bao giờ xoá được hạn).
> - *Cách làm:* đọc card hiện tại, gộp từng field (`input.x ?? card.x`, riêng `dueDate` dùng `!== undefined`), rồi ghi **toàn bộ** các cột. Đơn giản, dễ kiểm tra; hậu quả là "người ghi sau thắng" (BR-17), đã được chấp nhận ở v1.
> - *Quy tắc BR-10:* sau khi gộp, nếu `dueDate` là `null` thì ép `dueComplete = false`.

> **Kỹ thuật: kiểm tra giới hạn trong transaction có khoá**
> Giống bước 4: `lockList` (khoá dòng list) → `countInList` → `lastPosition` → INSERT, tất cả trong một transaction.

**Cạm bẫy**

- Card mới phải có `board_id` **và** `list_id`; lấy `board_id` từ list vừa tìm được.
- `z.iso.date()` kiểm tra cả ngày không tồn tại (30/02).
- Đừng quên `updated_at = now()` khi sửa.

**Tự kiểm tra (review)**

- [ ] Card mới ở cuối list; card thứ 201 → 409.
- [ ] `PATCH {}` → 422; `PATCH {title}` giữ nguyên `description`.
- [ ] Hạn hôm qua + chưa xong → `isOverdue: true`; đặt `dueComplete: true` → `false`; `dueDate: null` → `dueComplete` tự về `false`.
- [ ] Người ngoài board đọc/sửa card → 404.

---

## Bước 6. Kéo thả (phần khó nhất)

**Mục tiêu.** `POST /cards/:id/move` và `POST /lists/:id/move`. Client chỉ nói "thả vào **trước** phần tử nào" (hoặc xuống cuối), server tự tính vị trí. Mỗi lần kéo chỉ ghi **một dòng**.

**Làm theo thứ tự** (đây là bước nên làm bằng TDD)

1. **Viết `tests/position.test.ts` trước**, rồi viết các hàm thuần trong `lib/position.ts` cho đến khi xanh: `renumber`, `planInsert`.
2. `lists.repository.ts`: `siblings`, `setPosition`, `setPositions`. `lists.service.ts`: `move`. Schema `moveListSchema`, route.
3. `cards.repository.ts`: `siblings`, `setListAndPosition`, `setPositions`. `cards.service.ts`: `move`. Schema `moveCardSchema`, route.
4. `tests/move.test.ts` cho cả list lẫn card, kể cả các trường hợp biên.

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
> | Cuối danh sách (`before = null`) | `last.position + 1024` (hoặc `1024` nếu rỗng) | `[1024, 2048]` → `3072` |
> | Giữa `prev` và `before` | `(prev.position + before.position) / 2` | giữa `1024` và `2048` → `1536` |
> | Lên đầu (không có `prev`) | `before.position / 2` | trước `1024` → `512` |
>
> Coi "không có prev" là `prev.position = 0` thì hai công thức cuối là một: `lower = prev?.position ?? 0`, `position = lower + (before.position - lower) / 2`.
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
> *Vì sao phải có bước "đánh số lại".* Số thực có độ chính xác hữu hạn, và mỗi lần chèn vào **cùng một khe** là chia đôi khe đó: 1024 → 512 → 256 → ... Sau khoảng **20 lần** liên tiếp, khe chỉ còn cỡ 0.001; hơn nữa thì các số sẽ trùng nhau về mặt máy tính (double chỉ có khoảng 15-16 chữ số có nghĩa) và thứ tự hỏng. Vì thế đặt **ngưỡng** `MIN_GAP = 0.001`: thấy khe cạn thì **đánh số lại cả danh sách** thành 1024, 2048, 3072... (O(n) nhưng hiếm xảy ra), rồi chèn tiếp. Đánh đổi chung: *thường O(1) ghi, hiếm khi O(n)*.
>
> *Thiết kế dễ test.* Viết hàm thuần `planInsert(siblings, beforeId)` trả về `{ position, renumbered }`: `renumbered` là `null` hoặc danh sách `(id, position mới)` cần ghi xuống DB. Hàm không biết DB, nên test được bằng vài mảng số (xem `position.test.ts`). Service chỉ việc: lấy `siblings` → gọi hàm → (nếu có `renumbered` thì ghi) → ghi vị trí mới.
>
> *Cách khác & đánh đổi.*
> - **Số nguyên + dồn**: dễ hiểu nhất, nhưng ghi O(n) mỗi lần (xem trên).
> - **Danh sách liên kết** (`prev_id`/`next_id`): chèn O(1), nhưng sắp xếp cần truy vấn đệ quy, hỏng dây chuyền khi lỗi.
> - **Chuỗi (LexoRank của Jira)**: không bao giờ cạn "độ chính xác" theo cách này, nhưng phức tạp hơn nhiều. Số thực + đánh số lại là điểm cân bằng tốt cho quy mô 200 card/list.

> **Kỹ thuật: ghi nhiều dòng bằng một câu SQL (`unnest`)**
> Đánh số lại cần cập nhật N dòng. Thay vì N câu `UPDATE`, truyền hai mảng (`ids`, `positions`) rồi: `UPDATE cards c SET position = v.position FROM unnest($1::uuid[], $2::float8[]) AS v(id, position) WHERE c.id = v.id`. Một lần gọi DB. Ép kiểu mảng (`::uuid[]`, `::float8[]`) là bắt buộc để Postgres hiểu.

> **Kỹ thuật: khoá để hai người cùng kéo không hỏng thứ tự**
> Quy trình "đọc `siblings` → tính → ghi" có race: hai request cùng đọc một danh sách rồi cùng chèn vào cùng một khe sẽ ra **hai card trùng position**. Trong transaction, khoá dòng list đích (`FOR NO KEY UPDATE`, như bước 4) trước khi đọc `siblings`; list thì khoá dòng board. Hai lần kéo vào cùng list sẽ xếp hàng.

**Các trường hợp biên phải xử lý**

| Trường hợp | Kết quả |
| --- | --- |
| `beforeId` là chính phần tử đang kéo | Thả vào đúng chỗ cũ: trả 200, **không đổi gì** |
| `beforeId` không nằm trong list/board đích | 404 |
| List đích thuộc board **khác** (BR-7) | 404, card không đổi |
| Kéo sang list khác | Cập nhật cả `list_id` lẫn `position` trong cùng một câu `UPDATE` |
| Khe cạn | Đánh số lại rồi chèn; thứ tự vẫn đúng |

**Cạm bẫy**

- Lấy `siblings` phải **loại trừ chính phần tử đang kéo** (`id <> $2`), nếu không `prev` có thể là chính nó.
- Sắp xếp phải thêm `id` làm khoá phụ (`ORDER BY position, id`) để thứ tự ổn định khi hai phần tử có position bằng nhau.
- Kiểm tra list đích **cùng board** bằng `target.board_id !== card.board_id`, đừng chỉ kiểm tra "list có tồn tại".
- Dùng `db` của transaction cho `siblings`, `setPositions`, `setListAndPosition`.

**Tự kiểm tra (review)**

- [ ] `position.test.ts` phủ: thả cuối, giữa, đầu, `beforeId` lạ, khe cạn, và vòng lặp chèn 40 lần vào một khe.
- [ ] Kéo A vào giữa B và C: thứ tự B, A, C **và chỉ A bị đổi position** (test so sánh position trước/sau).
- [ ] Chèn liên tiếp 24 lần vào một khe: thứ tự vẫn đúng, position không trôi về 0.
- [ ] Kéo sang board khác → 404 và card không đổi.
- [ ] Người ngoài board gọi `move` → 404.

---

## Bước 7. Xem cả board trong một lần gọi

**Mục tiêu.** `GET /boards/:id` trả board, thành viên, label, và `lists[]` đã sắp xếp, mỗi list có `cards[]` đã sắp xếp. Số truy vấn **cố định**, kể cả 20 list × 200 card.

**Làm theo thứ tự**

1. `labels.dto.ts` và `labels.repository.ts` (chỉ `listByBoard` cho bước này).
2. `lists.repository.ts`: `listByBoard`.
3. `cards.dto.ts`: thêm `toCardSummary`; `cards.repository.ts`: `listSummaries(boardId)`.
4. `boards.service.ts`: viết lại `get`.
5. `tests/board-view.test.ts`, trong đó có test **đếm số truy vấn**.

**Khái niệm cần nắm**

> **Vấn đề: N+1 truy vấn**
> Cách ngây thơ: lấy danh sách list (1 truy vấn), rồi với **mỗi list** lấy card của nó (N truy vấn), rồi với **mỗi card** lấy label, người được giao, checklist (M truy vấn nữa). Board lớn thành hàng nghìn lần gọi DB, mỗi lần mất vài mili-giây vì còn phải đi qua mạng: chậm.
>
> **Cách làm đúng:** lấy **theo lô** — một truy vấn lấy *tất cả* card của board, và các thông tin phụ (label, assignee, tiến độ) được **gom ngay trong truy vấn đó**. Số truy vấn không phụ thuộc số card: 5 truy vấn (board, thành viên, label, list, card) chạy song song bằng `Promise.all`, cộng 1 truy vấn kiểm tra quyền.

> **Kỹ thuật: gom nhiều-nhiều bằng subquery `ARRAY(...)`**
> - *Vấn đề:* mỗi card có nhiều label, nhiều assignee. Nếu `JOIN` thẳng cả hai thì số dòng nhân lên (3 label × 2 người = 6 dòng cho 1 card) rồi phải `GROUP BY` để gộp lại, vừa chậm vừa dễ sai.
> - *Cách làm:* với mỗi card, dùng subquery `ARRAY(SELECT label_id FROM card_labels WHERE card_id = c.id)` để lấy thẳng mảng ID. Mỗi card vẫn **một dòng**. Tiến độ checklist cũng là hai subquery `count(*)`. Postgres thực hiện toàn bộ trong **một** câu SQL: đây vẫn là một lần gọi từ app, không phải N+1 (N+1 là N lần round-trip từ app tới DB).
> - Ép `count(*)::int` vì mặc định Postgres trả `bigint` và thư viện `pg` biến nó thành **chuỗi**.

> **Kỹ thuật: gom card vào list bằng `Map`**
> Ta có mảng phẳng `cards` (đã sắp theo list rồi theo position) và mảng `lists`. Duyệt `cards` một lần, nhét mỗi card vào `Map<listId, card[]>`; rồi với mỗi list lấy mảng từ Map. Độ phức tạp O(số card + số list), không lồng vòng lặp (lồng vòng lặp là O(list × card)).

> **Kỹ thuật: test "không N+1" bằng cách đếm truy vấn**
> Dùng `vi.spyOn(pool, "query")`, gọi API với board nhỏ, ghi số lần gọi, rồi gọi với board lớn (20 list × 200 card, chèn nhanh bằng `generate_series` trong SQL), và khẳng định hai số **bằng nhau**. Thêm khẳng định thời gian dưới 300 ms (NFR-3).

**Cạm bẫy**

- `ORDER BY` card phải theo **vị trí list rồi vị trí card** (JOIN `lists`), để thứ tự giống hệt trên màn hình.
- Card trong board chỉ là dạng **tóm tắt** (không có `description`, không có `checklistItems`); label và assignee là danh sách **ID**, client tra trong `labels[]` và `members[]` của cùng response.
- `Map.get(...) ?? []`: list không có card vẫn phải có `cards: []`.

**Tự kiểm tra (review)**

- [ ] Test đếm truy vấn xanh (số lần gọi bằng nhau giữa board nhỏ và board lớn).
- [ ] Không có `await` trong vòng `for` để lấy dữ liệu theo từng list/card.
- [ ] `isOverdue`, `progress`, `labelIds`, `assigneeIds` có mặt và đúng.
- [ ] Người ngoài board → 404.

---

## Bước 8. Labels và người được giao

**Mục tiêu.** CRUD label theo board; gắn/gỡ label cho card; giao/bỏ giao card cho thành viên.

**Làm theo thứ tự**

1. Label: `labels.schema.ts` → thêm các hàm còn lại của `labels.repository.ts` → `labels.service.ts` → `labels.routes.ts`, mount vào `app.ts`.
2. Card: thêm schema param (`cardLabelParamSchema`, `cardAssigneeParamSchema`) → hàm repository (đếm, kiểm tra tồn tại, gắn, gỡ) → `attachLabel`, `detachLabel`, `assign`, `unassign` trong `cards.service.ts` → route `PUT`/`DELETE`.
3. `tests/labels.test.ts` và `tests/assignees.test.ts`.

(Việc "bỏ assignee khi thành viên rời board" đã làm ở bước 3; bước này có test chứng minh nó chạy.)

**Khái niệm cần nắm**

- **Idempotent** (BR-12): làm một thao tác một lần hay nhiều lần đều ra cùng kết quả. Vì thế gắn label dùng **`PUT`** (đặt trạng thái "đã gắn"), không phải `POST` (tạo mới); gắn hai lần vẫn 204; gỡ thứ chưa gắn vẫn 204.
- **Cùng board (BR-7).** Label gắn vào card phải thuộc cùng board với card; nếu không thì **404** (từ góc nhìn của board này, label đó không tồn tại). Người được giao phải là thành viên: nếu không thì **422** kèm thông báo rõ (dữ liệu hợp lệ về kiểu nhưng vi phạm luật nghiệp vụ).
- **Xoá label** không xoá card: `card_labels` có `ON DELETE CASCADE` từ label, tự gỡ khỏi mọi card.

> **Kỹ thuật: idempotent bằng `INSERT ... ON CONFLICT DO NOTHING`**
> Bảng nối có PK ghép `(card_id, label_id)`. `INSERT ... ON CONFLICT DO NOTHING` nghĩa là "nếu cặp này đã có thì bỏ qua, không lỗi". Atomic ở DB nên không cần kiểm tra trước. Tuy vậy ta **vẫn kiểm tra trước** `hasLabel` để quyết định có áp **giới hạn 10 label/card** hay không: gắn lại cái đã có không được tính là "thêm".

> **Kỹ thuật: trùng tên label → 409 nhờ index**
> Bước 1 đã có index duy nhất `(board_id, lower(name))`. Service chỉ cần `try/catch` quanh `INSERT`/`UPDATE`, thấy mã `23505` thì ném `ConflictError`. Đổi tên label thành **đúng tên hiện tại của chính nó** vẫn hợp lệ: index không coi một dòng là trùng với chính nó.

**Cạm bẫy**

- Màu: validate `#RRGGBB` bằng regex; mặc định `#64748B`.
- Kiểm tra giới hạn label/board (20), label/card (10), assignee/card (10).
- Lúc `assign`: phải kiểm tra `assigneeId` là thành viên **của board chứa card**, không phải thành viên của một board bất kỳ.

**Tự kiểm tra (review)**

- [ ] Tạo `Bug` rồi `bug` cùng board → 409; board khác → được.
- [ ] Gắn label của board khác → 404.
- [ ] Gắn hai lần cùng label: hai lần 204, card chỉ có label đó một lần.
- [ ] Xoá label đang gắn ở 3 card: 3 card còn nguyên, không còn label.
- [ ] Giao card cho người ngoài board → 422.
- [ ] Member rời board: các card vẫn còn nhưng không còn assignee là họ.

---

## Bước 9. Checklist và tiến độ

**Mục tiêu.** Việc con trong card: tạo, đổi tên/tick, xoá; `progress`.

**Làm theo thứ tự**

1. `cards.schema.ts`: `itemIdParamSchema`, `createChecklistItemSchema`, `updateChecklistItemSchema`.
2. `cards.repository.ts`: `countItems`, `createItem`, `findItem`, `updateItem`, `removeItem`.
3. `cards.service.ts`: `createItem`, `updateItem`, `removeItem`, hàm `getItemAccessible`.
4. Ba route.
5. `tests/checklist.test.ts` và `tests/cascade.test.ts` (kiểm tra xoá dây chuyền: xoá card, xoá board).

**Khái niệm cần nắm**

- **Chuỗi truy ngược quyền:** việc con → card → board → thành viên. Route chỉ có `itemId`, nên service đi ngược: lấy item, lấy card của item (`getAccessible` đã kiểm tra thành viên).
- **Tiến độ** `progress = { done, total, percent }` với `percent = Math.round(done / total * 100)`, hoặc `null` khi `total = 0` (tránh chia cho 0).
- **Checklist độc lập với card (BR-11):** tick hết việc con **không** tự đổi `dueComplete` hay chuyển list. Đừng thêm "tính năng tiện" này.
- Việc con sắp theo `created_at` tăng dần; giới hạn 50.

**Cạm bẫy**

- `updateChecklistItemSchema` cho phép đổi `title` và/hoặc `isDone`, body rỗng → 422.
- Test xoá dây chuyền nên kiểm tra **trực tiếp bằng SQL** rằng dòng con không còn, không chỉ nhìn status code.

**Tự kiểm tra (review)**

- [ ] 3 việc con, 1 xong → `{done: 1, total: 3, percent: 33}`; chưa có việc nào → `null`.
- [ ] Tick hết: `dueComplete` và `listId` của card không đổi.
- [ ] Xoá card → checklist/label/assignee của nó biến mất; xoá board → list, card, label, checklist biến mất.

---

## Bước 10. Lọc card

**Mục tiêu.** `GET /boards/:id/cards?assigneeId=me&labelId=a,b&due=overdue&q=login`.

**Làm theo thứ tự**

1. `cards.schema.ts`: `filterCardsSchema` (đọc từ `req.query`).
2. `cards.repository.ts`: mở rộng `listSummaries` nhận bộ lọc (thay bản ở bước 7).
3. `cards.service.ts`: `search`; `boards.service.ts`: cập nhật chỗ gọi `listSummaries`.
4. Route; `tests/card-filter.test.ts`.

**Khái niệm cần nắm**

- Các bộ lọc kết hợp bằng **AND**; nhiều giá trị trong *cùng* một bộ lọc (`labelId=a,b`) kết hợp bằng **OR** (xem 7.3).
- `me` là bí danh của người đang gọi: service đổi thành ID thật **trước khi** gọi repository.
- `due`: `overdue`, `today`, `upcoming` đều kèm `NOT due_complete`; `none` là `due_date IS NULL`.

> **Kỹ thuật: dựng `WHERE` động mà vẫn chống SQL injection**
> - *Vấn đề:* số điều kiện thay đổi theo query; ghép chuỗi `'... WHERE title = ' + q` là mở cửa cho SQL injection.
> - *Cách làm:* giữ một mảng `params` và một mảng `where`. Mỗi điều kiện: `params.push(value)` rồi viết `$${params.length}` vào câu SQL. Cuối cùng `where.join(" AND ")`. **Giá trị người dùng không bao giờ nằm trong chuỗi SQL**, chỉ có các mẩu SQL cố định do ta viết (và ký hiệu `$n`) được nối.

> **Kỹ thuật: lọc quan hệ nhiều-nhiều bằng `EXISTS`**
> `WHERE EXISTS (SELECT 1 FROM card_labels l WHERE l.card_id = c.id AND l.label_id = ANY($2::uuid[]))`. Nếu `JOIN` thì card có 2 label khớp sẽ xuất hiện **hai lần** và cần `DISTINCT`. `EXISTS` chỉ hỏi "có tồn tại không", mỗi card tối đa một dòng. `= ANY(mảng)` là cách viết "thuộc danh sách" với một tham số mảng duy nhất, nên số label lọc bao nhiêu cũng vẫn là **một** `$n`.

> **Kỹ thuật: parse `labelId=a,b,c` bằng Zod**
> `z.string().transform((s) => s.split(",")).pipe(z.array(z.uuid()).min(1).max(20))`: tách chuỗi thành mảng, rồi kiểm tra từng phần tử là UUID. UUID sai → 422, đúng format nhưng không thuộc board → chỉ không khớp card nào (không lỗi).

> **Kỹ thuật: tìm chuỗi con an toàn (`ILIKE` + escape)**
> `q` được bọc `%...%`. Người dùng gõ `100%` thì `%` phải bị hiểu là ký tự thường: escape `%`, `_`, `\` thành `\%`, `\_`, `\\` trước khi bọc (dự án đã làm đúng như vậy ở `courses`). Test bằng `q=100%25` (URL encode của `%`).

**Cạm bẫy**

- Truyền `today` vào như **tham số** (`$n::date`) thay vì dùng `now()` trong SQL, để quy tắc "UTC" nằm ở một chỗ (`todayUtc()`) và test được.
- Sắp xếp kết quả y như board: JOIN `lists`, `ORDER BY list.position, card.position`.

**Tự kiểm tra (review)**

- [ ] `assigneeId=me&due=overdue` chỉ trả card **của người gọi** và **quá hạn**.
- [ ] `labelId` nhiều giá trị là OR; card có hai label khớp **không bị trùng**.
- [ ] `q=100%25` không bị hiểu thành wildcard.
- [ ] `due=whenever` → 422.
- [ ] Không chỗ nào nối giá trị người dùng vào chuỗi SQL.

---

## Bước 11. Test tích hợp với PostgreSQL thật và CI

**Mục tiêu.** Mọi tiêu chí nghiệm thu đánh dấu **(DB)** (mục 10 requirement) đều có test tự động, và CI chạy được chúng.

**Làm theo thứ tự**

1. Đối chiếu 33 tiêu chí mục 10 với các file test đã viết (bảng dưới); chỗ nào thiếu thì bổ sung.
2. Thêm `tests/unauthenticated.test.ts`: gọi các endpoint không kèm token, tất cả phải 401 (tiêu chí 5).
3. Sửa `.github/workflows/ci.yml`: thêm **service container** PostgreSQL cho job `check`, để `pnpm test` có DB.

**Khái niệm cần nắm**

- **Test tích hợp** chạy cả chuỗi routes → service → repository → DB thật, bắt được lỗi SQL, ràng buộc, transaction mà test mock không thấy.
- **Service container** của GitHub Actions: GitHub bật một container Postgres cạnh job, mở cổng 5432. `vitest.config.mts` trỏ sẵn tới `localhost:5432/app_test` nên chỉ cần tạo đúng user/mật khẩu/tên DB.

**Ánh xạ tiêu chí nghiệm thu → file test**

| Tiêu chí (mục 10) | File test |
| --- | --- |
| 1-4 Tài khoản | `auth.test.ts` |
| 5 Không có token | `unauthenticated.test.ts` |
| 6-13 Board, thành viên | `boards.test.ts`, `assignees.test.ts` (12), `cascade.test.ts` (13) |
| 14-15, 20 List, xoá dây chuyền | `lists.test.ts`, `move.test.ts`, `cards.test.ts`, `cascade.test.ts` |
| 16-19 Kéo thả | `move.test.ts`, `position.test.ts` |
| 21-23 Card | `cards.test.ts` |
| 24-28 Label, assignee | `labels.test.ts`, `assignees.test.ts` |
| 29 Checklist | `checklist.test.ts` |
| 30 Lọc | `card-filter.test.ts` |
| 31 Không N+1 | `board-view.test.ts` |
| 32-33 Nền tảng | `app.test.ts` (bước 12) |

**Cạm bẫy**

- Tên DB, user, mật khẩu của service container phải khớp `DATABASE_URL` trong `vitest.config.mts`.
- Thêm `options` health-check cho container để job không chạy test khi Postgres chưa sẵn sàng.

**Tự kiểm tra (review)**

- [ ] Xoá DB test rồi chạy lại `pnpm test` từ đầu vẫn xanh (test tự migrate).
- [ ] Chạy test hai lần liên tiếp vẫn xanh (không phụ thuộc dữ liệu lần trước).
- [ ] CI xanh trên nhánh (push lên GitHub để xem).

---

## Bước 12. OpenAPI và tài liệu

**Mục tiêu.** Mọi route có trong `/docs`; tài liệu trong repo khớp code.

**Làm theo thứ tự**

1. `src/docs/openapi.ts`: mô tả từng route. Request body **sinh từ chính schema Zod** (hàm `json(schema)` có sẵn), nên không lệch với code.
2. Test trong `tests/app.test.ts`: danh sách endpoint ở 7.1 phải đều có trong `openapiSpec.paths` (tiêu chí 33).
3. **Đồng bộ tài liệu (CLAUDE.md bắt buộc):** các file bạn đã sửa mà `docs/MANUAL-SETUP.md` có trích code block cần được cập nhật cùng lúc. Với bài này gồm: `src/errors.ts`, `src/db/pool.ts`, `src/config/env.ts`, `.env.example` (bảng biến môi trường), `src/modules/auth/*` (4 file), `src/app.ts`, `src/docs/openapi.ts`, `vitest.config.mts`, `tests/app.test.ts`, `.github/workflows/ci.yml`. Với module mới, thêm phần mô tả vào MANUAL-SETUP hoặc ghi rõ ở README rằng chúng nằm ngoài hướng dẫn dựng-từ-đầu.
4. Cập nhật `README.md` (các endpoint mới, cách chạy test với `app_test`).
5. Chạy đủ 4 lệnh: `pnpm check`, `pnpm typecheck`, `pnpm test`, `pnpm build`.

> **Kỹ thuật: mô tả route bằng một hàm nhỏ**
> Hơn 30 route với cùng khuôn (tag, bảo mật, tham số đường dẫn, body, danh sách lỗi) mà viết tay từng cái sẽ rất dài và dễ sai. Hàm trợ giúp `op(tag, summary, { ok, params, body, errors })` dựng đúng khuôn OpenAPI; mỗi route còn lại **một lệnh gọi**. Bản này dựa trên `io: "input"` của `z.toJSONSchema` nên tài liệu mô tả đúng cái client **gửi** (trước khi áp default).

**Tự kiểm tra (review)**

- [ ] Mở `http://localhost:3000/docs`, thử gọi vài route bằng nút *Authorize* với token.
- [ ] Mỗi route mới có test; mỗi file module có đủ 4 tầng, không SQL ngoài repository.
- [ ] Không có `req.user!`, không có `../` trong import (dùng `@/...`).
- [ ] Mọi biến môi trường mới có ở cả `env.ts` và `.env.example`.

---

# PHẦN 2. CODE ĐÁP ÁN (copy chạy được)

Mở phần này **sau khi** bạn tự làm xong bước tương ứng ở Phần 1.

Cách đọc:

- **Tạo file**: copy nguyên file.
- **Sửa file**: thêm/thay đúng đoạn được chỉ ra (dòng neo in trong dấu `` ` ``). Sau khi dán, chạy `pnpm check:fix` để Biome tự căn lại format.
- Các file cùng một bước được xếp theo thứ tự nên làm: migration → lỗi/cấu hình → thư viện dùng chung → mỗi module (schema → dto → repository → service → routes) → `app.ts` → test.
- Số test là số trong bản đáp án (để bạn so, không bắt buộc khớp).

---

## Bước 1. Migration và nền tảng

**Tạo file `migrations/002_task_board.sql`**

```sql
CREATE TABLE boards (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE board_members (
  board_id  UUID NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  user_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role      TEXT NOT NULL CHECK (role IN ('owner', 'member')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (board_id, user_id)
);
-- Index một phần: mỗi board tối đa MỘT dòng role = 'owner'.
CREATE UNIQUE INDEX board_members_one_owner_idx ON board_members(board_id) WHERE role = 'owner';
CREATE INDEX board_members_user_id_idx ON board_members(user_id);

CREATE TABLE lists (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id   UUID NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  position   DOUBLE PRECISION NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX lists_board_position_idx ON lists(board_id, position);

CREATE TABLE cards (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id     UUID NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  list_id      UUID NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  position     DOUBLE PRECISION NOT NULL,
  due_date     DATE,
  due_complete BOOLEAN NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX cards_list_position_idx ON cards(list_id, position);
CREATE INDEX cards_board_id_idx ON cards(board_id);

CREATE TABLE labels (
  id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id UUID NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  name     TEXT NOT NULL,
  color    TEXT NOT NULL DEFAULT '#64748B'
);
-- Không phân biệt hoa thường: "Bug" và "bug" là một.
CREATE UNIQUE INDEX labels_board_name_idx ON labels(board_id, lower(name));

CREATE TABLE card_labels (
  card_id  UUID NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  label_id UUID NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
  PRIMARY KEY (card_id, label_id)
);
CREATE INDEX card_labels_label_id_idx ON card_labels(label_id);

CREATE TABLE card_assignees (
  card_id UUID NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (card_id, user_id)
);
CREATE INDEX card_assignees_user_id_idx ON card_assignees(user_id);

CREATE TABLE checklist_items (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id    UUID NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  is_done    BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX checklist_items_card_id_idx ON checklist_items(card_id);
```

**Sửa file `src/errors.ts`**

Thêm vào **cuối file**:

```ts
export class LimitExceededError extends AppError {
  constructor(message = "Limit exceeded") {
    super(409, message, "LIMIT_EXCEEDED");
  }
}
```

**Sửa file `src/config/env.ts`**

**Thay** đoạn bắt đầu bằng `const schema = z` bằng:

```ts
const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(3000),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
    DATABASE_URL: z.string().min(1),
    JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
    JWT_EXPIRES_IN: z.string().default("1h"),
    CORS_ORIGIN: z.string().default("*"),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
    TRUST_PROXY: z.coerce.number().int().min(0).default(1),
  })
  .superRefine((v, ctx) => {
    if (v.NODE_ENV !== "production") return;
    if (v.CORS_ORIGIN === "*") {
      ctx.addIssue({
        code: "custom",
        path: ["CORS_ORIGIN"],
        message: "must not be * in production",
      });
    }
    if (v.JWT_SECRET.startsWith("change-me")) {
      ctx.addIssue({
        code: "custom",
        path: ["JWT_SECRET"],
        message: "must not be the example value",
      });
    }
  });
```

**Sửa file `.env.example`**

**Thay** đoạn bắt đầu bằng `NODE_ENV=development` bằng:

```bash
NODE_ENV=development
PORT=3000
LOG_LEVEL=debug
# Chạy app trên host (pnpm dev) -> localhost. Trong docker compose -> được override thành host "db".
DATABASE_URL=postgres://app:app@localhost:5432/app
JWT_SECRET=change-me-to-a-long-random-string-at-least-32-chars
JWT_EXPIRES_IN=1h
CORS_ORIGIN=http://localhost:5173
RATE_LIMIT_MAX=100
# Giới hạn riêng cho đăng ký / đăng nhập: số request mỗi 15 phút mỗi IP
AUTH_RATE_LIMIT_MAX=20
# Số lớp reverse proxy đứng trước app (0 = chạy thẳng, không proxy)
TRUST_PROXY=1
```

**Sửa file `vitest.config.mts`**

**Thay** đoạn bắt đầu bằng `export default defineConfig({` bằng:

```ts
export default defineConfig({
  resolve: { alias: { "@": path.resolve(path.dirname(fileURLToPath(import.meta.url)), "src") } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    env: {
      NODE_ENV: "test",
      DATABASE_URL: "postgres://app:app@localhost:5432/app_test",
      JWT_SECRET: "test-secret-test-secret-test-secret",
      LOG_LEVEL: "silent",
      RATE_LIMIT_MAX: "100000",
      AUTH_RATE_LIMIT_MAX: "100000",
    },
  },
});
```

**Sửa file `src/db/pool.ts`**

Thêm ngay sau khối `import` hiện có:

```ts
// Mặc định pg đổi cột DATE thành Date theo múi giờ máy -> dễ lệch ngày. Giữ nguyên chuỗi "YYYY-MM-DD".
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);
```

Thêm ngay **sau** đoạn bắt đầu bằng `pool.on("error", (err) => logger.error({ err }, "Unexpected idle PostgreSQL client error"));`:

```ts
/** Thứ cần để chạy SQL: cả `pool` lẫn client trong transaction đều thoả. */
export interface Db {
  query<T extends pg.QueryResultRow>(text: string, params?: unknown[]): Promise<pg.QueryResult<T>>;
}
```

**Tạo file `src/lib/limits.ts`**

```ts
/** Giới hạn nghiệp vụ (BR-9). Vượt thì ném LimitExceededError. */
export const LIMITS = {
  boardsPerUser: 50,
  listsPerBoard: 20,
  cardsPerList: 200,
  membersPerBoard: 20,
  labelsPerBoard: 20,
  labelsPerCard: 10,
  assigneesPerCard: 10,
  checklistItemsPerCard: 50,
} as const;
```

**Sửa file `src/modules/auth/auth.routes.ts`**

**Thay** đoạn bắt đầu bằng `import { Router } from "express";` bằng:

```ts
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { env } from "@/config/env";
import { currentUser, requireAuth } from "@/middleware/auth";
import { loginSchema, registerSchema } from "./auth.schema";
import { authService } from "./auth.service";
```

**Thay** đoạn bắt đầu bằng `const authLimiter = rateLimit({` bằng:

```ts
// Stricter limit on credential endpoints to slow brute force.
const authLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: env.AUTH_RATE_LIMIT_MAX,
  standardHeaders: "draft-7",
  legacyHeaders: false,
});
```


**Cách áp dụng migration và chạy kiểm tra:**

Sau khi tạo xong file migration `migrations/002_task_board.sql`, có 2 cách để áp dụng (apply) file mới này vào database:

- **Cách 1: Chỉ bật container DB, chạy lệnh migrate từ máy host (khuyên dùng khi dev)**:
  1. Bật container DB (nếu chưa bật):
     ```bash
     docker compose up -d db
     ```
  2. Áp dụng migration cho DB dev (`app`):
     ```bash
     pnpm db:migrate
     ```
  3. Áp dụng migration cho DB test (`app_test`):
     ```bash
     DATABASE_URL=postgres://app:app@localhost:5432/app_test pnpm db:migrate
     ```

- **Cách 2: Khi chạy toàn bộ hệ thống bằng Docker Compose (`docker compose up`)**:
  - Thư mục `./migrations` đã được mount trực tiếp vào container `api`. Khi container boot, [src/server.ts](file:///home/fai/company/aihay/mini-app/mini-app-server/src/server.ts) tự động gọi `await migrate();`.
  - Bạn có thể áp dụng ngay bên trong container API đang chạy:
     ```bash
     docker compose exec api pnpm db:migrate
     ```
  - Hoặc khởi động lại container API:
     ```bash
     docker compose restart api
     ```

**Kiểm tra các bảng đã được tạo thành công:**

```bash
# Xem danh sách bảng trong DB dev:
docker compose exec db psql -U app -d app -c "\dt"

# Xem danh sách bảng trong DB test:
docker compose exec db psql -U app -d app_test -c "\dt"
```
*(Bạn sẽ thấy các bảng mới xuất hiện: `boards`, `board_members`, `lists`, `cards`, `labels`, `card_labels`, `card_assignees`, `checklist_items`)*

**Chạy 3 lệnh kiểm tra nền:**
```bash
pnpm check && pnpm typecheck && pnpm test          # 12 test cũ vẫn xanh
```

> **Ghi chú quan trọng:**
> - **Không** dùng lệnh thủ công `psql < migrations/002_task_board.sql` trực tiếp vào DB, vì bảng quản lý migration `schema_migrations` sẽ không ghi nhận file này đã chạy, dẫn đến lỗi trùng bảng (`relation already exists`) khi app khởi động.
> - Từ bước 2, mỗi file test sẽ tự gọi `migrate()` khi bắt đầu, nên bước chạy tay ở trên chỉ để bạn chủ động kiểm tra cấu trúc bảng. Khi `pnpm dev` khởi động, server cũng tự động migrate DB dev (`app`).

---

## Bước 2. Bổ sung tài khoản

**Sửa file `src/modules/auth/auth.schema.ts`**

Thêm vào **cuối file**:

```ts
export const updateMeSchema = z.object({ name: z.string().trim().min(1).max(100) });

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8).max(128),
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ["newPassword"],
    message: "New password must be different from the current one",
  });

export type UpdateMeInput = z.infer<typeof updateMeSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
```

**Sửa file `src/modules/auth/auth.repository.ts`**

**Thay** đoạn bắt đầu bằng `export const authRepository = {` bằng:

```ts
export const authRepository = {
  async findByEmail(email: string): Promise<UserRow | undefined> {
    const { rows } = await query<UserRow>("SELECT * FROM users WHERE email = $1", [email]);
    return rows[0];
  },
  async findById(id: string): Promise<UserRow | undefined> {
    const { rows } = await query<UserRow>("SELECT * FROM users WHERE id = $1", [id]);
    return rows[0];
  },
  async create(email: string, passwordHash: string, name: string): Promise<UserRow> {
    const { rows } = await query<UserRow>(
      "INSERT INTO users(email, password_hash, name) VALUES ($1, $2, $3) RETURNING *",
      [email, passwordHash, name],
    );
    const row = rows[0];
    if (!row) throw new Error("Insert returned no row");
    return row;
  },
  async updateName(id: string, name: string): Promise<UserRow | undefined> {
    const { rows } = await query<UserRow>("UPDATE users SET name = $2 WHERE id = $1 RETURNING *", [
      id,
      name,
    ]);
    return rows[0];
  },
  async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    await query("UPDATE users SET password_hash = $2 WHERE id = $1", [id, passwordHash]);
  },
```

**Sửa file `src/modules/auth/auth.service.ts`**

**Thay** đoạn bắt đầu bằng `import { ConflictError, NotFoundError, UnauthorizedError } from "@/errors";` bằng:

```ts
import { ConflictError, NotFoundError, UnauthorizedError } from "@/errors";
import { hashPassword, verifyPassword } from "@/lib/password";
import { signToken } from "@/middleware/auth";
import { authRepository, type UserRow } from "./auth.repository";
import type { ChangePasswordInput, LoginInput, RegisterInput, UpdateMeInput } from "./auth.schema";
```

Thêm ngay **sau** đoạn bắt đầu bằng `async me(id: string) {`:

```ts
  async updateMe(id: string, input: UpdateMeInput) {
    const user = await authRepository.updateName(id, input.name);
    if (!user) throw new NotFoundError("User not found");
    return toPublic(user);
  },

  async changePassword(id: string, input: ChangePasswordInput) {
    const user = await authRepository.findById(id);
    if (!user) throw new NotFoundError("User not found");
    if (!(await verifyPassword(input.currentPassword, user.password_hash))) {
      throw new UnauthorizedError("Current password is incorrect");
    }
    await authRepository.updatePasswordHash(id, await hashPassword(input.newPassword));
  },
```

**Sửa file `src/modules/auth/auth.routes.ts`**

**Thay** đoạn bắt đầu bằng `import { Router } from "express";` bằng:

```ts
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { env } from "@/config/env";
import { currentUser, requireAuth } from "@/middleware/auth";
import { changePasswordSchema, loginSchema, registerSchema, updateMeSchema } from "./auth.schema";
import { authService } from "./auth.service";
```

Thêm vào **cuối file**:

```ts
authRouter.patch("/me", requireAuth, async (req, res) => {
  res.json(await authService.updateMe(currentUser(req).id, updateMeSchema.parse(req.body)));
});

authRouter.patch("/me/password", requireAuth, async (req, res) => {
  await authService.changePassword(currentUser(req).id, changePasswordSchema.parse(req.body));
  res.status(204).end();
});
```

**Tạo file `tests/helpers.ts`**

```ts
import { randomUUID } from "node:crypto";
import request from "supertest";
import { createApp } from "@/app";
import { pool } from "@/db/pool";

export const app = createApp();

export interface TestUser {
  id: string;
  email: string;
  name: string;
  token: string;
}

/** Mỗi test tự tạo user với email ngẫu nhiên nên các test không đụng nhau và không cần dọn DB. */
export async function registerUser(name = "Tester"): Promise<TestUser> {
  const email = `${randomUUID()}@example.com`;
  const res = await request(app)
    .post("/api/auth/register")
    .send({ email, password: "password123", name });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${res.text}`);
  return { id: res.body.user.id, email, name, token: res.body.token };
}

export const bearer = (user: TestUser) => ({ Authorization: `Bearer ${user.token}` });

export async function createBoard(user: TestUser, title = "Board") {
  const res = await request(app).post("/api/boards").set(bearer(user)).send({ title });
  if (res.status !== 201) throw new Error(`createBoard failed: ${res.status} ${res.text}`);
  return res.body as { id: string };
}

/** Lấy cả board (kèm list + card) để kiểm tra thứ tự. */
export async function getBoard(user: TestUser, boardId: string) {
  const res = await request(app).get(`/api/boards/${boardId}`).set(bearer(user));
  if (res.status !== 200) throw new Error(`getBoard failed: ${res.status} ${res.text}`);
  return res.body;
}

export async function addMember(owner: TestUser, boardId: string, member: TestUser) {
  const res = await request(app)
    .post(`/api/boards/${boardId}/members`)
    .set(bearer(owner))
    .send({ email: member.email });
  if (res.status !== 201) throw new Error(`addMember failed: ${res.status} ${res.text}`);
}

export async function createCard(user: TestUser, listId: string, title = "Card", extra = {}) {
  const res = await request(app)
    .post(`/api/lists/${listId}/cards`)
    .set(bearer(user))
    .send({ title, ...extra });
  if (res.status !== 201) throw new Error(`createCard failed: ${res.status} ${res.text}`);
  return res.body as { id: string; listId: string; boardId: string };
}

/** Đọc thẳng DB để kiểm tra thứ tự, không phụ thuộc endpoint xem cả board. */
export async function listIds(boardId: string): Promise<string[]> {
  const { rows } = await pool.query(
    "SELECT id FROM lists WHERE board_id = $1 ORDER BY position, id",
    [boardId],
  );
  return rows.map((r) => r.id);
}

export async function listTitles(boardId: string): Promise<string[]> {
  const { rows } = await pool.query(
    "SELECT title FROM lists WHERE board_id = $1 ORDER BY position, id",
    [boardId],
  );
  return rows.map((r) => r.title);
}

export async function cardTitles(listId: string): Promise<string[]> {
  const { rows } = await pool.query(
    "SELECT title FROM cards WHERE list_id = $1 ORDER BY position, id",
    [listId],
  );
  return rows.map((r) => r.title);
}

/** Tạo board mới và trả luôn id các list mặc định: todo, doing, done. */
export async function boardWithLists(user: TestUser) {
  const board = await createBoard(user);
  const [todo, doing, done] = (await listIds(board.id)) as [string, string, string];
  return { boardId: board.id, todo, doing, done };
}

/** Ngày `YYYY-MM-DD` (UTC) lệch `days` ngày so với hôm nay: -1 là hôm qua, 5 là 5 ngày nữa. */
export const dayOffset = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** Tạo label; trả về response của supertest để test tự kiểm tra status. */
export const makeLabel = (user: TestUser, boardId: string, name: string) =>
  request(app).post(`/api/boards/${boardId}/labels`).set(bearer(user)).send({ name });
```

**Tạo file `tests/auth.test.ts`**

```ts
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "@/db/migrate";
import { closePool } from "@/db/pool";
import { app, bearer, registerUser } from "./helpers";

beforeAll(migrate);
afterAll(closePool);

describe("auth", () => {
  it("đăng ký hợp lệ -> 201, có token, không có password_hash", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ email: `a${Date.now()}@x.com`, password: "password123", name: "An" });
    expect(res.status).toBe(201);
    expect(res.body.token).toBeTruthy();
    expect(JSON.stringify(res.body)).not.toContain("password_hash");
  });

  it("đăng ký trùng email khác hoa thường -> 409", async () => {
    const user = await registerUser();
    const res = await request(app)
      .post("/api/auth/register")
      .send({ email: user.email.toUpperCase(), password: "password123", name: "Dup" });
    expect(res.status).toBe(409);
  });

  it("đăng nhập sai mật khẩu giống hệt email không tồn tại", async () => {
    const user = await registerUser();
    const wrongPassword = await request(app)
      .post("/api/auth/login")
      .send({ email: user.email, password: "wrong-password" });
    const unknownEmail = await request(app)
      .post("/api/auth/login")
      .send({ email: "nobody@example.com", password: "wrong-password" });
    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
  });

  it("PATCH /auth/me đổi tên", async () => {
    const user = await registerUser();
    const res = await request(app)
      .patch("/api/auth/me")
      .set(bearer(user))
      .send({ name: "  Tên mới  " });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("Tên mới");
  });

  it("đổi mật khẩu sai currentPassword -> 401 và mật khẩu không đổi", async () => {
    const user = await registerUser();
    const res = await request(app)
      .patch("/api/auth/me/password")
      .set(bearer(user))
      .send({ currentPassword: "not-the-password", newPassword: "another-password" });
    expect(res.status).toBe(401);
    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: user.email, password: "password123" });
    expect(login.status).toBe(200);
  });

  it("đổi mật khẩu đúng -> 204 và đăng nhập được bằng mật khẩu mới", async () => {
    const user = await registerUser();
    const res = await request(app)
      .patch("/api/auth/me/password")
      .set(bearer(user))
      .send({ currentPassword: "password123", newPassword: "another-password" });
    expect(res.status).toBe(204);
    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: user.email, password: "another-password" });
    expect(login.status).toBe(200);
  });

  it("mật khẩu mới trùng mật khẩu cũ -> 422", async () => {
    const user = await registerUser();
    const res = await request(app)
      .patch("/api/auth/me/password")
      .set(bearer(user))
      .send({ currentPassword: "password123", newPassword: "password123" });
    expect(res.status).toBe(422);
  });
});
```


**Chạy kiểm tra:** `pnpm check && pnpm typecheck && pnpm test`. Bản đáp án: 19 test.

---

## Bước 3. Boards, thành viên và cổng phân quyền

**Tạo file `src/lib/position.ts`**

```ts
// Sắp xếp bằng position số thực (BR-8). Toàn bộ là hàm thuần: không đụng DB nên rất dễ test.

export const POSITION_STEP = 1024; // khoảng cách mặc định giữa hai phần tử liền kề
```

**Tạo file `src/modules/boards/boards.schema.ts`**

```ts
import { z } from "zod";

export const boardIdParamSchema = z.object({ id: z.uuid() });
export const memberParamSchema = z.object({ id: z.uuid(), userId: z.uuid() });

const title = z.string().trim().min(1).max(100);
const description = z.string().trim().max(2000);

export const createBoardSchema = z.object({ title, description: description.default("") });

// Không dùng `.partial()` trên schema có `.default()`: default sẽ bị áp lên field vắng mặt
// và ghi đè dữ liệu cũ bằng "". Nên khai báo riêng, mọi field tuỳ chọn.
export const updateBoardSchema = z
  .object({ title: title.optional(), description: description.optional() })
  .refine((v) => Object.keys(v).length > 0, { message: "At least one field is required" });

export const addMemberSchema = z.object({ email: z.email().transform((e) => e.toLowerCase()) });

export type CreateBoardInput = z.infer<typeof createBoardSchema>;
export type UpdateBoardInput = z.infer<typeof updateBoardSchema>;
export type AddMemberInput = z.infer<typeof addMemberSchema>;
```

**Tạo file `src/modules/boards/board-access.ts`**

```ts
import { ForbiddenError, NotFoundError } from "@/errors";
import { boardsRepository, type Role } from "./boards.repository";

/**
 * Cửa kiểm tra quyền dùng chung (BR-1). Mọi service đều gọi hàm này TRƯỚC khi làm gì khác.
 * Không phải thành viên -> 404 (không phải 403) để không lộ board nào tồn tại.
 */
export async function requireBoardMember(boardId: string, userId: string): Promise<Role> {
  const role = await boardsRepository.findRole(boardId, userId);
  if (!role) throw new NotFoundError("Board not found");
  return role;
}

/** Như trên, nhưng thành viên thường bị 403 (BR-2). */
export async function requireBoardOwner(boardId: string, userId: string): Promise<void> {
  const role = await requireBoardMember(boardId, userId);
  if (role !== "owner") throw new ForbiddenError("Only the board owner can do this");
}
```

**Tạo file `src/modules/boards/boards.repository.ts`**

```ts
import { type Db, pool, query } from "@/db/pool";
import { POSITION_STEP } from "@/lib/position";

export type Role = "owner" | "member";

export interface BoardRow {
  id: string;
  title: string;
  description: string;
  created_at: Date;
  updated_at: Date;
}

export interface BoardWithRoleRow extends BoardRow {
  role: Role;
  member_count: number;
}

export interface MemberRow {
  user_id: string;
  name: string;
  email: string;
  role: Role;
  joined_at: Date;
}

const DEFAULT_LISTS = ["To Do", "Doing", "Done"];

export const boardsRepository = {
  async create(db: Db, title: string, description: string): Promise<BoardRow> {
    const { rows } = await db.query<BoardRow>(
      "INSERT INTO boards(title, description) VALUES ($1, $2) RETURNING *",
      [title, description],
    );
    const row = rows[0];
    if (!row) throw new Error("Insert returned no row");
    return row;
  },

  async addMember(db: Db, boardId: string, userId: string, role: Role): Promise<void> {
    await db.query("INSERT INTO board_members(board_id, user_id, role) VALUES ($1, $2, $3)", [
      boardId,
      userId,
      role,
    ]);
  },

  /** Ba list mặc định, position 1024 / 2048 / 3072, trong một câu INSERT. */
  async createDefaultLists(db: Db, boardId: string): Promise<void> {
    await db.query(
      `INSERT INTO lists(board_id, title, position)
       SELECT $1, t.title, t.ord * ${POSITION_STEP}
       FROM unnest($2::text[]) WITH ORDINALITY AS t(title, ord)`,
      [boardId, DEFAULT_LISTS],
    );
  },

  async countBoardsOfUser(db: Db, userId: string): Promise<number> {
    const { rows } = await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM board_members WHERE user_id = $1",
      [userId],
    );
    return rows[0]?.n ?? 0;
  },

  async countMembers(boardId: string): Promise<number> {
    const { rows } = await query<{ n: number }>(
      "SELECT count(*)::int AS n FROM board_members WHERE board_id = $1",
      [boardId],
    );
    return rows[0]?.n ?? 0;
  },

  async listForUser(userId: string): Promise<BoardWithRoleRow[]> {
    const { rows } = await query<BoardWithRoleRow>(
      `SELECT b.*, m.role,
         (SELECT count(*)::int FROM board_members x WHERE x.board_id = b.id) AS member_count
       FROM boards b
       JOIN board_members m ON m.board_id = b.id AND m.user_id = $1
       ORDER BY b.created_at DESC, b.id
       LIMIT 50`,
      [userId],
    );
    return rows;
  },

  async findById(id: string): Promise<BoardRow | undefined> {
    const { rows } = await query<BoardRow>("SELECT * FROM boards WHERE id = $1", [id]);
    return rows[0];
  },

  /** Vai trò của user trong board, `undefined` nếu không phải thành viên. */
  async findRole(boardId: string, userId: string, db: Db = pool): Promise<Role | undefined> {
    const { rows } = await db.query<{ role: Role }>(
      "SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2",
      [boardId, userId],
    );
    return rows[0]?.role;
  },

  async update(id: string, title: string, description: string): Promise<BoardRow | undefined> {
    const { rows } = await query<BoardRow>(
      `UPDATE boards SET title = $2, description = $3, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id, title, description],
    );
    return rows[0];
  },

  async remove(id: string): Promise<void> {
    await query("DELETE FROM boards WHERE id = $1", [id]);
  },

  async listMembers(boardId: string): Promise<MemberRow[]> {
    const { rows } = await query<MemberRow>(
      `SELECT m.user_id, u.name, u.email, m.role, m.joined_at
       FROM board_members m JOIN users u ON u.id = m.user_id
       WHERE m.board_id = $1
       ORDER BY (m.role = 'owner') DESC, m.joined_at, m.user_id`,
      [boardId],
    );
    return rows;
  },

  async findMember(boardId: string, userId: string): Promise<MemberRow | undefined> {
    const { rows } = await query<MemberRow>(
      `SELECT m.user_id, u.name, u.email, m.role, m.joined_at
       FROM board_members m JOIN users u ON u.id = m.user_id
       WHERE m.board_id = $1 AND m.user_id = $2`,
      [boardId, userId],
    );
    return rows[0];
  },

  /** Gỡ user khỏi mọi card của board này (BR-5). Card vẫn còn. */
  async removeAssigneesOfUser(db: Db, boardId: string, userId: string): Promise<void> {
    await db.query(
      `DELETE FROM card_assignees ca USING cards c
       WHERE ca.card_id = c.id AND c.board_id = $1 AND ca.user_id = $2`,
      [boardId, userId],
    );
  },

  async removeMember(db: Db, boardId: string, userId: string): Promise<void> {
    await db.query("DELETE FROM board_members WHERE board_id = $1 AND user_id = $2", [
      boardId,
      userId,
    ]);
  },
};
```

**Tạo file `src/modules/boards/boards.service.ts`**

```ts
import { withTransaction } from "@/db/pool";
import { ConflictError, ForbiddenError, LimitExceededError, NotFoundError } from "@/errors";
import { LIMITS } from "@/lib/limits";
import { authRepository } from "@/modules/auth/auth.repository";
import { requireBoardMember, requireBoardOwner } from "./board-access";
import {
  type BoardRow,
  type BoardWithRoleRow,
  boardsRepository,
  type MemberRow,
} from "./boards.repository";
import type { AddMemberInput, CreateBoardInput, UpdateBoardInput } from "./boards.schema";

const PG_UNIQUE_VIOLATION = "23505";

const toBoardDto = (b: BoardRow) => ({
  id: b.id,
  title: b.title,
  description: b.description,
  createdAt: b.created_at,
  updatedAt: b.updated_at,
});

const toListItemDto = (b: BoardWithRoleRow) => ({
  ...toBoardDto(b),
  role: b.role,
  memberCount: b.member_count,
});

const toMemberDto = (m: MemberRow) => ({
  userId: m.user_id,
  name: m.name,
  email: m.email,
  role: m.role,
  joinedAt: m.joined_at,
});

export const boardsService = {
  /** BR-3: board + owner + 3 list mặc định, tất cả trong MỘT transaction. */
  async create(userId: string, input: CreateBoardInput) {
    return withTransaction(async (db) => {
      if ((await boardsRepository.countBoardsOfUser(db, userId)) >= LIMITS.boardsPerUser) {
        throw new LimitExceededError(`You can be in at most ${LIMITS.boardsPerUser} boards`);
      }
      const board = await boardsRepository.create(db, input.title, input.description);
      await boardsRepository.addMember(db, board.id, userId, "owner");
      await boardsRepository.createDefaultLists(db, board.id);
      return { ...toBoardDto(board), role: "owner" as const, memberCount: 1 };
    });
  },

  async list(userId: string) {
    return (await boardsRepository.listForUser(userId)).map(toListItemDto);
  },

  /** Xem một board: thông tin + thành viên (bước 7 sẽ mở rộng thành cả bảng). */
  async get(boardId: string, userId: string) {
    const role = await requireBoardMember(boardId, userId);
    const [board, members] = await Promise.all([
      boardsRepository.findById(boardId),
      boardsRepository.listMembers(boardId),
    ]);
    if (!board) throw new NotFoundError("Board not found");
    return {
      ...toBoardDto(board),
      role,
      members: members.map((m) => ({
        userId: m.user_id,
        name: m.name,
        email: m.email,
        role: m.role,
      })),
    };
  },

  async update(boardId: string, userId: string, input: UpdateBoardInput) {
    await requireBoardOwner(boardId, userId);
    const board = await boardsRepository.findById(boardId);
    if (!board) throw new NotFoundError("Board not found");
    const updated = await boardsRepository.update(
      boardId,
      input.title ?? board.title,
      input.description ?? board.description,
    );
    if (!updated) throw new NotFoundError("Board not found");
    return toBoardDto(updated);
  },

  async remove(boardId: string, userId: string) {
    await requireBoardOwner(boardId, userId);
    await boardsRepository.remove(boardId); // ON DELETE CASCADE dọn list, card, label...
  },

  async listMembers(boardId: string, userId: string) {
    await requireBoardMember(boardId, userId);
    return (await boardsRepository.listMembers(boardId)).map(toMemberDto);
  },

  /** BR-4: thêm bằng email, người đó phải có tài khoản, vào ngay không cần chấp nhận. */
  async addMember(boardId: string, userId: string, input: AddMemberInput) {
    await requireBoardOwner(boardId, userId);
    const target = await authRepository.findByEmail(input.email);
    if (!target) throw new NotFoundError("No user with that email");
    if (await boardsRepository.findRole(boardId, target.id)) {
      throw new ConflictError("User is already a member");
    }
    if ((await boardsRepository.countMembers(boardId)) >= LIMITS.membersPerBoard) {
      throw new LimitExceededError(`A board has at most ${LIMITS.membersPerBoard} members`);
    }
    try {
      await withTransaction(async (db) => {
        if ((await boardsRepository.countBoardsOfUser(db, target.id)) >= LIMITS.boardsPerUser) {
          throw new LimitExceededError("That user is already in the maximum number of boards");
        }
        await boardsRepository.addMember(db, boardId, target.id, "member");
      });
    } catch (err) {
      // Hai request trùng nhau cùng lọt qua bước kiểm tra: PRIMARY KEY chặn, ta đổi thành 409.
      if ((err as { code?: string }).code === PG_UNIQUE_VIOLATION) {
        throw new ConflictError("User is already a member");
      }
      throw err;
    }
    const member = await boardsRepository.findMember(boardId, target.id);
    if (!member) throw new NotFoundError("Member not found");
    return toMemberDto(member);
  },

  /** BR-5 + mục 5.6. Thứ tự kiểm tra quan trọng: xem chú thích từng bước. */
  async removeMember(boardId: string, callerId: string, targetId: string) {
    const callerRole = await requireBoardMember(boardId, callerId); // 1) không phải thành viên: 404
    if (callerId !== targetId && callerRole !== "owner") {
      throw new ForbiddenError("Only the owner can remove other members"); // 2) member xoá người khác
    }
    const targetRole = await boardsRepository.findRole(boardId, targetId);
    if (!targetRole) throw new NotFoundError("Member not found"); // 3) đích không ở trong board
    if (targetRole === "owner") throw new ForbiddenError("The owner cannot leave the board"); // 4)

    await withTransaction(async (db) => {
      await boardsRepository.removeAssigneesOfUser(db, boardId, targetId);
      await boardsRepository.removeMember(db, boardId, targetId);
    });
  },
};
```

**Tạo file `src/modules/boards/boards.routes.ts`**

```ts
import { Router } from "express";
import { currentUser, requireAuth } from "@/middleware/auth";
import {
  addMemberSchema,
  boardIdParamSchema,
  createBoardSchema,
  memberParamSchema,
  updateBoardSchema,
} from "./boards.schema";
import { boardsService } from "./boards.service";

export const boardsRouter = Router();

boardsRouter.get("/boards", requireAuth, async (req, res) => {
  res.json(await boardsService.list(currentUser(req).id));
});

boardsRouter.post("/boards", requireAuth, async (req, res) => {
  const board = await boardsService.create(currentUser(req).id, createBoardSchema.parse(req.body));
  res.status(201).json(board);
});

boardsRouter.get("/boards/:id", requireAuth, async (req, res) => {
  const { id } = boardIdParamSchema.parse(req.params);
  res.json(await boardsService.get(id, currentUser(req).id));
});

boardsRouter.patch("/boards/:id", requireAuth, async (req, res) => {
  const { id } = boardIdParamSchema.parse(req.params);
  res.json(await boardsService.update(id, currentUser(req).id, updateBoardSchema.parse(req.body)));
});

boardsRouter.delete("/boards/:id", requireAuth, async (req, res) => {
  const { id } = boardIdParamSchema.parse(req.params);
  await boardsService.remove(id, currentUser(req).id);
  res.status(204).end();
});

boardsRouter.get("/boards/:id/members", requireAuth, async (req, res) => {
  const { id } = boardIdParamSchema.parse(req.params);
  res.json(await boardsService.listMembers(id, currentUser(req).id));
});

boardsRouter.post("/boards/:id/members", requireAuth, async (req, res) => {
  const { id } = boardIdParamSchema.parse(req.params);
  const member = await boardsService.addMember(
    id,
    currentUser(req).id,
    addMemberSchema.parse(req.body),
  );
  res.status(201).json(member);
});

boardsRouter.delete("/boards/:id/members/:userId", requireAuth, async (req, res) => {
  const { id, userId } = memberParamSchema.parse(req.params);
  await boardsService.removeMember(id, currentUser(req).id, userId);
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
  app.use("/api", boardsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
```

**Tạo file `tests/boards.test.ts`**

```ts
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "@/db/migrate";
import { closePool, pool } from "@/db/pool";
import { addMember, app, bearer, createBoard, getBoard, registerUser } from "./helpers";

beforeAll(migrate);
afterAll(closePool);

describe("boards", () => {
  it("tạo board: người tạo là owner, có đúng 3 list mặc định theo thứ tự", async () => {
    const an = await registerUser("An");
    const board = await createBoard(an, "Sprint");
    const full = await getBoard(an, board.id);
    expect(full.role).toBe("owner");
    const { rows } = await pool.query(
      "SELECT title, position FROM lists WHERE board_id = $1 ORDER BY position",
      [board.id],
    );
    expect(rows.map((r) => r.title)).toEqual(["To Do", "Doing", "Done"]);
    expect(rows.map((r) => r.position)).toEqual([1024, 2048, 3072]);
  });

  it("người ngoài board gọi GET -> 404", async () => {
    const an = await registerUser();
    const binh = await registerUser();
    const board = await createBoard(an);
    const res = await request(app).get(`/api/boards/${board.id}`).set(bearer(binh));
    expect(res.status).toBe(404);
  });

  it("owner thêm Binh bằng email -> Binh thấy board với role member", async () => {
    const an = await registerUser();
    const binh = await registerUser();
    const board = await createBoard(an);
    await addMember(an, board.id, binh);
    const res = await request(app).get("/api/boards").set(bearer(binh));
    const mine = res.body.find((b: { id: string }) => b.id === board.id);
    expect(mine.role).toBe("member");
    expect(mine.memberCount).toBe(2);
  });

  it("thêm email chưa đăng ký -> 404; thêm người đã là thành viên -> 409", async () => {
    const an = await registerUser();
    const binh = await registerUser();
    const board = await createBoard(an);
    const missing = await request(app)
      .post(`/api/boards/${board.id}/members`)
      .set(bearer(an))
      .send({ email: "ghost@example.com" });
    expect(missing.status).toBe(404);
    await addMember(an, board.id, binh);
    const again = await request(app)
      .post(`/api/boards/${board.id}/members`)
      .set(bearer(an))
      .send({ email: binh.email });
    expect(again.status).toBe(409);
  });

  it("member thường làm việc của owner -> 403", async () => {
    const an = await registerUser();
    const binh = await registerUser();
    const chi = await registerUser();
    const board = await createBoard(an);
    await addMember(an, board.id, binh);
    const patch = await request(app)
      .patch(`/api/boards/${board.id}`)
      .set(bearer(binh))
      .send({ title: "x" });
    const del = await request(app).delete(`/api/boards/${board.id}`).set(bearer(binh));
    const add = await request(app)
      .post(`/api/boards/${board.id}/members`)
      .set(bearer(binh))
      .send({ email: chi.email });
    expect([patch.status, del.status, add.status]).toEqual([403, 403, 403]);
  });

  it("PATCH board chỉ đổi field được gửi; body rỗng -> 422", async () => {
    const an = await registerUser();
    const board = await createBoard(an, "Cũ");
    await request(app)
      .patch(`/api/boards/${board.id}`)
      .set(bearer(an))
      .send({ description: "mô tả" });
    const res = await request(app).patch(`/api/boards/${board.id}`).set(bearer(an)).send({});
    expect(res.status).toBe(422);
    const full = await getBoard(an, board.id);
    expect(full.title).toBe("Cũ");
    expect(full.description).toBe("mô tả");
  });

  it("owner không rời được board -> 403", async () => {
    const an = await registerUser();
    const board = await createBoard(an);
    const res = await request(app)
      .delete(`/api/boards/${board.id}/members/${an.id}`)
      .set(bearer(an));
    expect(res.status).toBe(403);
  });

  it("member không xoá được người khác -> 403; owner xoá được member -> 204", async () => {
    const an = await registerUser();
    const binh = await registerUser();
    const chi = await registerUser();
    const board = await createBoard(an);
    await addMember(an, board.id, binh);
    await addMember(an, board.id, chi);
    const byMember = await request(app)
      .delete(`/api/boards/${board.id}/members/${chi.id}`)
      .set(bearer(binh));
    expect(byMember.status).toBe(403);
    const byOwner = await request(app)
      .delete(`/api/boards/${board.id}/members/${chi.id}`)
      .set(bearer(an));
    expect(byOwner.status).toBe(204);
  });

  it("giới hạn 20 thành viên mỗi board -> 409 LIMIT_EXCEEDED", async () => {
    const an = await registerUser();
    const board = await createBoard(an);
    const extra = await Promise.all(Array.from({ length: 20 }, () => registerUser()));
    for (const u of extra.slice(0, 19)) await addMember(an, board.id, u);
    const res = await request(app)
      .post(`/api/boards/${board.id}/members`)
      .set(bearer(an))
      .send({ email: extra[19]?.email });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("LIMIT_EXCEEDED");
  });
});
```


**Điểm cần để ý khi đối chiếu**

- `boardsService.create`: toàn bộ ba thao tác dùng `db` của `withTransaction`.
- `board-access.ts` là **file duy nhất** quyết định 404 hay 403 cho board.
- `removeMember`: bốn bước kiểm tra theo đúng thứ tự đã nêu ở Phần 1.
- `get` ở bước này là **bản tạm**, bước 7 sẽ thay.

**Chạy kiểm tra:** bản đáp án 28 test.

---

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

/** Card đầy đủ (CARD-2): ghép card + label + assignee + checklist; 4 truy vấn chạy song song. */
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

**Thay** đoạn bắt đầu bằng `async get(boardId: string, userId: string) {` bằng:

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

## Bước 10. Lọc card

**Sửa file `src/modules/boards/boards.service.ts`**

**Thay** đoạn bắt đầu bằng `async get(boardId: string, userId: string) {` bằng:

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

**Thay** đoạn bắt đầu bằng `async listSummaries(boardId: string): Promise<CardSummaryRow[]> {` bằng:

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

## Bước 11. Test tích hợp và CI

**Tạo file `tests/unauthenticated.test.ts`**

```ts
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "@/db/migrate";
import { closePool } from "@/db/pool";
import { app } from "./helpers";

beforeAll(migrate);
afterAll(closePool);

describe("unauthenticated", () => {
  it("không có token thì mọi endpoint của board đều 401", async () => {
    const id = "00000000-0000-4000-8000-000000000000";
    const calls = [
      request(app).get("/api/boards"),
      request(app).post("/api/boards").send({ title: "x" }),
      request(app).get(`/api/boards/${id}`),
      request(app).post(`/api/boards/${id}/lists`).send({ title: "x" }),
      request(app).patch(`/api/lists/${id}`).send({ title: "x" }),
      request(app).get(`/api/cards/${id}`),
      request(app).post(`/api/cards/${id}/move`).send({ listId: id }),
      request(app).get(`/api/boards/${id}/labels`),
      request(app).patch(`/api/labels/${id}`).send({ name: "x" }),
      request(app).patch(`/api/checklist-items/${id}`).send({ isDone: true }),
    ];
    for (const res of await Promise.all(calls)) expect(res.status).toBe(401);
  });
});
```


Thêm service container vào job `check` của `.github/workflows/ci.yml` (đặt ngay dưới `runs-on: ubuntu-latest`):

```yaml
    services:
      postgres:
        image: postgres:17-alpine
        env:
          POSTGRES_USER: app
          POSTGRES_PASSWORD: app
          POSTGRES_DB: app_test
        ports:
          - 5432:5432
        options: >-
          --health-cmd "pg_isready -U app -d app_test"
          --health-interval 5s
          --health-timeout 3s
          --health-retries 10
```

> Phần YAML này không chạy được trên máy bạn nên chưa được kiểm chứng như code; nó là cấu hình chuẩn của GitHub Actions và khớp `DATABASE_URL` trong `vitest.config.mts`. Hãy xác nhận bằng cách push và xem job `check`.

**Chạy kiểm tra:** bản đáp án 72 test.

---

## Bước 12. OpenAPI và tài liệu

**Sửa file `src/docs/openapi.ts`**

**Thay** đoạn bắt đầu bằng `import { z } from "zod";` bằng:

```ts
import { z } from "zod";
import {
  changePasswordSchema,
  loginSchema,
  registerSchema,
  updateMeSchema,
} from "@/modules/auth/auth.schema";
import {
  addMemberSchema,
  createBoardSchema,
  updateBoardSchema,
} from "@/modules/boards/boards.schema";
import {
  createCardSchema,
  createChecklistItemSchema,
  moveCardSchema,
  updateCardSchema,
  updateChecklistItemSchema,
} from "@/modules/cards/cards.schema";
import { createCourseSchema, updateCourseSchema } from "@/modules/courses/courses.schema";
import { createLabelSchema, updateLabelSchema } from "@/modules/labels/labels.schema";
import { createListSchema, moveListSchema, updateListSchema } from "@/modules/lists/lists.schema";
```

**Thay** đoạn bắt đầu bằng `export const openapiSpec = {` bằng:

```ts
// ---- Task board: mỗi route mô tả bằng một dòng `op(...)` để file không phình ra ----
const errorText: Record<number, string> = {
  401: "Unauthorized",
  403: "Forbidden (member trying an owner-only action)",
  404: "Not found (or not a member of the board)",
  409: "Conflict or LIMIT_EXCEEDED",
  422: "Validation error",
```

Thêm vào **cuối file**:

```ts
const pathParam = (name: string) => ({
  name,
  in: "path",
  required: true,
  schema: { type: "string", format: "uuid" },
});
const queryParam = (name: string, description: string) => ({
  name,
  in: "query",
  description,
  schema: { type: "string" },
});

interface OpOptions {
  ok: number;
  params?: string[];
  query?: ReturnType<typeof queryParam>[];
  body?: z.ZodType;
  errors?: number[];
}
function op(tag: string, summary: string, o: OpOptions) {
  return {
    tags: [tag],
    summary,
    security: secured,
    parameters: [...(o.params ?? []).map(pathParam), ...(o.query ?? [])],
    ...(o.body ? { requestBody: { required: true, content: json(o.body) } } : {}),
    responses: {
      [o.ok]: { description: "Success" },
      ...Object.fromEntries(
        [401, ...(o.errors ?? [])].map((c) => [c, { description: errorText[c], ...errorRef }]),
      ),
    },
  };
}

const taskBoardPaths = {
  "/api/auth/me/password": {
    patch: op("Auth", "Change password", {
      ok: 204,
      body: changePasswordSchema,
      errors: [422],
    }),
  },
  "/api/boards": {
    get: op("Boards", "My boards", { ok: 200 }),
    post: op("Boards", "Create board (owner + 3 default lists)", {
      ok: 201,
      body: createBoardSchema,
      errors: [409, 422],
    }),
  },
  "/api/boards/{id}": {
    get: op("Boards", "Whole board: members, labels, lists with cards", {
      ok: 200,
      params: ["id"],
      errors: [404],
    }),
    patch: op("Boards", "Update board (owner)", {
      ok: 200,
      params: ["id"],
      body: updateBoardSchema,
      errors: [403, 404, 422],
    }),
    delete: op("Boards", "Delete board (owner)", { ok: 204, params: ["id"], errors: [403, 404] }),
  },
  "/api/boards/{id}/members": {
    get: op("Boards", "List members", { ok: 200, params: ["id"], errors: [404] }),
    post: op("Boards", "Add member by email (owner)", {
      ok: 201,
      params: ["id"],
      body: addMemberSchema,
      errors: [403, 404, 409, 422],
    }),
  },
  "/api/boards/{id}/members/{userId}": {
    delete: op("Boards", "Remove member or leave board", {
      ok: 204,
      params: ["id", "userId"],
      errors: [403, 404],
    }),
  },
  "/api/boards/{id}/lists": {
    post: op("Lists", "Create list at the end", {
      ok: 201,
      params: ["id"],
      body: createListSchema,
      errors: [404, 409, 422],
    }),
  },
  "/api/lists/{id}": {
    patch: op("Lists", "Rename list", {
      ok: 200,
      params: ["id"],
      body: updateListSchema,
      errors: [404, 422],
    }),
    delete: op("Lists", "Delete list and its cards", { ok: 204, params: ["id"], errors: [404] }),
  },
  "/api/lists/{id}/move": {
    post: op("Lists", "Drag a list (beforeListId, empty = end)", {
      ok: 200,
      params: ["id"],
      body: moveListSchema,
      errors: [404, 422],
    }),
  },
  "/api/lists/{id}/cards": {
    post: op("Cards", "Create card at the end of the list", {
      ok: 201,
      params: ["id"],
      body: createCardSchema,
      errors: [404, 409, 422],
    }),
  },
  "/api/boards/{id}/cards": {
    get: op("Cards", "Filter cards of a board", {
      ok: 200,
      params: ["id"],
      query: [
        queryParam("assigneeId", "uuid or `me`"),
        queryParam("labelId", "comma separated uuids (OR)"),
        queryParam("due", "overdue | today | upcoming | none"),
        queryParam("q", "substring of title, case-insensitive"),
      ],
      errors: [404, 422],
    }),
  },
  "/api/cards/{id}": {
    get: op("Cards", "Full card", { ok: 200, params: ["id"], errors: [404] }),
    patch: op("Cards", "Update card (partial)", {
      ok: 200,
      params: ["id"],
      body: updateCardSchema,
      errors: [404, 422],
    }),
    delete: op("Cards", "Delete card", { ok: 204, params: ["id"], errors: [404] }),
  },
  "/api/cards/{id}/move": {
    post: op("Cards", "Drag a card to a list of the same board", {
      ok: 200,
      params: ["id"],
      body: moveCardSchema,
      errors: [404, 422],
    }),
  },
  "/api/cards/{id}/labels/{labelId}": {
    put: op("Cards", "Attach label (idempotent)", {
      ok: 204,
      params: ["id", "labelId"],
      errors: [404, 409],
    }),
    delete: op("Cards", "Detach label", { ok: 204, params: ["id", "labelId"], errors: [404] }),
  },
  "/api/cards/{id}/assignees/{userId}": {
    put: op("Cards", "Assign a board member (idempotent)", {
      ok: 204,
      params: ["id", "userId"],
      errors: [404, 409, 422],
    }),
    delete: op("Cards", "Unassign", { ok: 204, params: ["id", "userId"], errors: [404] }),
  },
  "/api/cards/{id}/checklist-items": {
    post: op("Cards", "Add checklist item", {
      ok: 201,
      params: ["id"],
      body: createChecklistItemSchema,
      errors: [404, 409, 422],
    }),
  },
  "/api/checklist-items/{itemId}": {
    patch: op("Cards", "Rename / tick checklist item", {
      ok: 200,
      params: ["itemId"],
      body: updateChecklistItemSchema,
      errors: [404, 422],
    }),
    delete: op("Cards", "Delete checklist item", { ok: 204, params: ["itemId"], errors: [404] }),
  },
  "/api/boards/{id}/labels": {
    get: op("Labels", "Labels of a board", { ok: 200, params: ["id"], errors: [404] }),
    post: op("Labels", "Create label", {
      ok: 201,
      params: ["id"],
      body: createLabelSchema,
      errors: [404, 409, 422],
    }),
  },
  "/api/labels/{id}": {
    patch: op("Labels", "Update label", {
      ok: 200,
      params: ["id"],
      body: updateLabelSchema,
      errors: [404, 409, 422],
    }),
    delete: op("Labels", "Delete label (removed from all cards)", {
      ok: 204,
      params: ["id"],
      errors: [404],
    }),
  },

};

export const openapiSpec = {
  openapi: "3.0.3",
  info: { title: "mini-app-demo API", version: "0.1.0", description: "Education demo backend" },
  servers: [{ url: "/" }],
  tags: [
    { name: "Auth" },
    { name: "Boards" },
    { name: "Lists" },
    { name: "Cards" },
    { name: "Labels" },
    { name: "Courses" },
    { name: "Health" },
  ],
  components: {
    securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
    schemas: {
      Error: {
        type: "object",
        properties: {
          error: {
            type: "object",
            properties: {
              code: { type: "string" },
              message: { type: "string" },
              details: {},
            },
          },
        },
      },
    },
  },
  paths: {
    ...taskBoardPaths,
    "/health": {
      get: { tags: ["Health"], summary: "Liveness", responses: { 200: { description: "OK" } } },
    },
    "/ready": {
      get: {
        tags: ["Health"],
        summary: "Readiness (checks DB)",
        responses: { 200: { description: "Ready" }, 503: { description: "DB down" } },
      },
    },
    "/api/auth/register": {
      post: {
        tags: ["Auth"],
        summary: "Register a user",
        requestBody: { required: true, content: json(registerSchema) },
        responses: {
          201: { description: "Created" },
          409: { description: "Email taken", ...errorRef },
          422: { description: "Validation error", ...errorRef },
        },
      },
    },
    "/api/auth/login": {
      post: {
        tags: ["Auth"],
        summary: "Login, returns JWT",
        requestBody: { required: true, content: json(loginSchema) },
        responses: {
          200: { description: "OK" },
          401: { description: "Invalid credentials", ...errorRef },
        },
      },
    },
    "/api/auth/me": {
      patch: op("Auth", "Update my name", { ok: 200, body: updateMeSchema, errors: [422] }),
      get: {
        tags: ["Auth"],
        summary: "Current user",
        security: secured,
        responses: {
          200: { description: "OK" },
          401: { description: "Unauthorized", ...errorRef },
        },
      },
    },
    "/api/courses": {
      get: {
        tags: ["Courses"],
        summary: "List courses (paginated)",
        parameters: [
          { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
          {
            name: "limit",
            in: "query",
            schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
          },
          { name: "search", in: "query", schema: { type: "string" } },
        ],
        responses: { 200: { description: "OK" } },
      },
      post: {
        tags: ["Courses"],
        summary: "Create course",
        security: secured,
        requestBody: { required: true, content: json(createCourseSchema) },
        responses: {
          201: { description: "Created" },
          401: { description: "Unauthorized", ...errorRef },
          422: { description: "Validation error", ...errorRef },
        },
      },
    },
    "/api/courses/{id}": {
      get: {
        tags: ["Courses"],
        summary: "Get course",
        parameters: [idParam],
        responses: { 200: { description: "OK" }, 404: { description: "Not found", ...errorRef } },
      },
      patch: {
        tags: ["Courses"],
        summary: "Update own course",
        security: secured,
        parameters: [idParam],
        requestBody: { required: true, content: json(updateCourseSchema) },
        responses: {
          200: { description: "OK" },
          403: { description: "Not owner", ...errorRef },
          404: { description: "Not found", ...errorRef },
        },
      },
      delete: {
        tags: ["Courses"],
        summary: "Delete own course",
        security: secured,
        parameters: [idParam],
        responses: {
          204: { description: "Deleted" },
          403: { description: "Not owner", ...errorRef },
          404: { description: "Not found", ...errorRef },
        },
      },
    },
  },

};
```

**Sửa file `tests/app.test.ts`**

**Thay** đoạn bắt đầu bằng `import request from "supertest";` bằng:

```ts
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "@/app";
import { openapiSpec } from "@/docs/openapi";
```

Thêm ngay **sau** đoạn bắt đầu bằng `describe("app", () => {`:

```ts
describe("openapi", () => {
  // Mọi endpoint ở mục 7.1 của requirement phải có trong tài liệu API.
  const endpoints = [
    "POST /api/auth/register",
    "POST /api/auth/login",
    "GET /api/auth/me",
    "PATCH /api/auth/me",
    "PATCH /api/auth/me/password",
    "GET /api/boards",
    "POST /api/boards",
    "GET /api/boards/{id}",
    "PATCH /api/boards/{id}",
    "DELETE /api/boards/{id}",
    "GET /api/boards/{id}/members",
    "POST /api/boards/{id}/members",
    "DELETE /api/boards/{id}/members/{userId}",
    "POST /api/boards/{id}/lists",
    "PATCH /api/lists/{id}",
    "POST /api/lists/{id}/move",
    "DELETE /api/lists/{id}",
    "POST /api/lists/{id}/cards",
    "GET /api/boards/{id}/cards",
    "GET /api/cards/{id}",
    "PATCH /api/cards/{id}",
    "POST /api/cards/{id}/move",
    "DELETE /api/cards/{id}",
    "GET /api/boards/{id}/labels",
    "POST /api/boards/{id}/labels",
    "PATCH /api/labels/{id}",
    "DELETE /api/labels/{id}",
    "PUT /api/cards/{id}/labels/{labelId}",
    "DELETE /api/cards/{id}/labels/{labelId}",
    "PUT /api/cards/{id}/assignees/{userId}",
    "DELETE /api/cards/{id}/assignees/{userId}",
    "POST /api/cards/{id}/checklist-items",
    "PATCH /api/checklist-items/{itemId}",
    "DELETE /api/checklist-items/{itemId}",
  ];

  it.each(endpoints)("có %s", (endpoint) => {
    const [method, path] = endpoint.split(" ") as [string, string];
    const paths = openapiSpec.paths as Record<string, Record<string, unknown>>;
    expect(paths[path]?.[method.toLowerCase()]).toBeDefined();
  });
});
```


**Chạy kiểm tra (đủ 4 lệnh):**

```bash
pnpm check && pnpm typecheck && pnpm test && pnpm build
```

Bản đáp án: 106 test, build thành công.

**Thử bằng tay (tuỳ chọn):** `pnpm dev`, mở `http://localhost:3000/docs`. Hoặc dùng curl:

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

## Phụ lục A. Tự review cuối cùng

Sau bước 12, đọc lại toàn bộ diff với danh sách này:

**Bảo mật và phân quyền**

- [ ] Mọi service chạm dữ liệu board đều gọi `requireBoardMember`/`requireBoardOwner`/`getAccessible` trước (NFR-2).
- [ ] Người ngoài board **luôn 404** (BR-1), member làm việc owner-only **luôn 403** (BR-2).
- [ ] Không có SQL nối chuỗi với dữ liệu người dùng; mọi giá trị đi qua `$n`.
- [ ] Không có `req.user!`; dùng `currentUser(req)`.

**Đúng đắn dữ liệu**

- [ ] Thao tác ghi nhiều dòng nằm trong transaction (tạo board, xoá thành viên, đánh số lại position, chèn có kiểm tra giới hạn).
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

---

## Phụ lục B. Lỗi hay gặp

| Triệu chứng | Nguyên nhân thường gặp |
| --- | --- |
| Test báo `relation "boards" does not exist` | Chưa có file test nào gọi `migrate()`, hoặc `app_test` chưa được tạo (Bước 0). |
| Test báo `database "app_test" does not exist` | Chưa chạy lệnh `CREATE DATABASE app_test` ở Bước 0. |
| `429 Too Many Requests` trong test | Thiếu `AUTH_RATE_LIMIT_MAX`/`RATE_LIMIT_MAX` lớn trong `vitest.config.mts` (Bước 1). |
| `dueDate` lệch một ngày | Quên parser cho kiểu `DATE` ở `pool.ts` (Bước 1). |
| `memberCount`/`count` là chuỗi `"3"` thay vì số `3` | Thiếu `::int` sau `count(*)`. |
| PATCH xoá mất `description` | Dùng `.partial()` trên schema có `.default()` (Bước 3). |
| Hai card cùng `position` sau khi kéo | Quên khoá list (`FOR NO KEY UPDATE`) hoặc đọc `siblings` ngoài transaction. |
| `PATCH {dueDate: null}` không xoá được hạn | Dùng `??` thay vì `!== undefined` cho `dueDate`. |
| Lỗi `could not determine data type of parameter $n` | Thiếu ép kiểu (`::date`, `::uuid[]`, `::float8[]`) ở tham số truyền vào SQL. |
| Lỗi import `@/...` khi build | Quên `tsc-alias` (đã có trong `pnpm build`); chạy `pnpm build`, đừng chạy `tsc` trần. |
| Biome báo format sau khi dán code | Chạy `pnpm check:fix`. |
