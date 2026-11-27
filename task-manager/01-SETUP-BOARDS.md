# Task Board 1/4 — Chuẩn bị, nền tảng, boards và phân quyền

[← README](README.md) · **01** · [02: Lists, cards, kéo thả →](02-LISTS-CARDS.md)

File này dựng **móng** cho cả dự án: 8 bảng mới, các viên gạch dùng chung (lỗi, kiểu `Db`, giới hạn), bổ sung tài khoản, bộ helper test, và cổng phân quyền `requireBoardMember` mà mọi bước sau đều gọi.

| Bước | Nội dung | Hướng dẫn | Đáp án |
| --- | --- | --- | --- |
| 0 | **Chuẩn bị** (`.env`, DB test, nhánh, chạy thử) | [Phần 0](#buoc-0) | |
| 1 | Migration và nền tảng | [P1](#p1-b1) | [P2](#p2-b1) |
| 2 | Bổ sung tài khoản | [P1](#p1-b2) | [P2](#p2-b2) |
| 3 | Boards, thành viên và cổng phân quyền | [P1](#p1-b3) | [P2](#p2-b3) |
| | Lỗi hay gặp | [Xem](#loi-hay-gap) | |

---

<a id="buoc-0"></a>

# PHẦN 0. CHUẨN BỊ (làm một lần)

Làm trong repo `mini-app-server` ở trạng thái gốc (xem [README → Cần có trước khi bắt đầu](README.md#can-co-truoc)).

1. **Tạo file `.env` từ mẫu.** Repo gốc chỉ có `.env.example`, mà `pnpm dev`, `pnpm db:migrate` và service `api` của Docker Compose đều đọc `.env`:

   ```bash
   cp .env.example .env
   ```

2. **Bật PostgreSQL.** `docker compose up -d db` (service `db` trong `docker-compose.yml`).
3. **Tạo database riêng cho test.** Test ghi dữ liệu thật vào DB, nên tuyệt đối không dùng chung với DB dev (`app`):

   ```bash
   docker compose exec db psql -U app -d app -c "CREATE DATABASE app_test;"
   ```

   `vitest.config.mts` đã trỏ sẵn tới `postgres://app:app@localhost:5432/app_test`. Mỗi file test có dùng DB tự chạy migration khi bắt đầu (`beforeAll(migrate)`), nên không cần làm gì thêm.
4. **Tạo nhánh làm việc:** `git switch -c feature/task-board`.
5. **Chạy 3 lệnh nền** (`check`, `typecheck`, `test`) và chắc chắn đang xanh. Có 12 test sẵn. Nếu đỏ từ đầu thì sửa trước, đừng cộng thêm lỗi mới lên.
6. **Đọc nhanh** requirement mục 3 (dữ liệu), 4 (quy tắc nghiệp vụ BR-1..17) và 5 (luồng): [REQUIREMENTS-TASK-MANAGER.md](REQUIREMENTS-TASK-MANAGER.md). Tài liệu này sẽ trích dẫn `BR-x` và mục `5.x` liên tục.

---

# PHẦN 1. HƯỚNG DẪN TỰ LÀM (không code)

Mỗi bước gồm: **Mục tiêu** → **Làm theo thứ tự** → **Khái niệm** → **Kỹ thuật/thuật toán** (hộp riêng) → **Cạm bẫy** → **Tự kiểm tra** (checklist review).

---

<a id="p1-b1"></a>

## Bước 1. Migration và nền tảng

**Mục tiêu.** Database có đủ 8 bảng mới; code có sẵn những viên gạch nhỏ mà các bước sau dùng: lỗi `LimitExceededError`, kiểu `Db`, bảng hằng số giới hạn `LIMITS`, và cấu hình để test không bị rate limit chặn.

**Làm theo thứ tự**

1. Viết `migrations/002_task_board.sql` theo requirement 3.2. Tạo bảng **cha trước, con sau** (`boards` → `board_members` → `lists` → `cards` → `labels` → `card_labels` → `card_assignees` → `checklist_items`) vì khoá ngoại chỉ trỏ được vào bảng đã tồn tại. Index:
   - 7 index thường theo danh sách cuối mục 3.2: `board_members_user_id_idx`, `lists_board_position_idx` (`board_id, position`), `cards_list_position_idx` (`list_id, position`), `cards_board_id_idx`, `card_labels_label_id_idx`, `card_assignees_user_id_idx`, `checklist_items_card_id_idx`.
   - 2 index duy nhất: `board_members_one_owner_idx` (một phần, chỉ dòng owner) và `labels_board_name_idx` (trên `board_id, lower(name)`).
2. `src/errors.ts`: thêm `LimitExceededError` ở cuối file (409, code `LIMIT_EXCEEDED`, message mặc định), theo khuôn các lỗi có sẵn.
3. `src/config/env.ts`: thêm `AUTH_RATE_LIMIT_MAX` (số nguyên dương, mặc định 20) vào schema env, cạnh `RATE_LIMIT_MAX`.
4. `.env.example`: thêm `AUTH_RATE_LIMIT_MAX=20` ngay sau dòng `RATE_LIMIT_MAX`, kèm một dòng chú thích phía trên. (`.env` đã copy ở Bước 0 không bắt buộc sửa: thiếu thì dùng mặc định 20.)
5. `vitest.config.mts`: trong `test.env`, đặt cả `RATE_LIMIT_MAX` lẫn `AUTH_RATE_LIMIT_MAX` thành `"100000"`.
6. `src/db/pool.ts`: (a) ngay sau khối import, đăng ký parser cho kiểu `DATE` (`pg.types.setTypeParser`) trả nguyên chuỗi; (b) sau dòng `pool.on("error", ...)`, khai báo và export `interface Db` có đúng một method `query<T>(text, params?)` trả `Promise<pg.QueryResult<T>>`.
7. Tạo `src/lib/limits.ts`: hằng `LIMITS` (`as const`) gom mọi giới hạn BR-9: `boardsPerUser` 50, `listsPerBoard` 20, `cardsPerList` 200, `membersPerBoard` 20, `labelsPerBoard` 20, `labelsPerCard` 10, `assigneesPerCard` 10, `checklistItemsPerCard` 50.
8. `src/modules/auth/auth.routes.ts`: import `env`, rồi cho `authLimiter` dùng `env.AUTH_RATE_LIMIT_MAX` thay cho số 20 cứng (cửa sổ 15 phút giữ nguyên).
9. Áp migration vào DB dev và DB test, kiểm tra bảng (cách làm ở [Phần 2](#p2-b1)).

**Khái niệm cần nắm**

- **Migration chỉ tiến.** `001_init.sql` đã chạy thì không bao giờ sửa; thay đổi mới luôn là file `00N` mới. Runner của dự án (`migrate.ts`) chạy mỗi file đúng một lần theo thứ tự tên.
- **Khoá ngoại (FK)** bảo đảm chỉ trỏ tới bản ghi có thật. **`ON DELETE CASCADE`** nghĩa là xoá dòng cha thì DB tự xoá các dòng con. Nhờ vậy BR-6 ("xoá board xoá hết list, card...") nằm ở DB chứ không phải ở một vòng lặp trong code, không thể quên.
- **PK ghép** `(card_id, label_id)` ở bảng nối: chặn nối trùng một cặp hai lần. `board_members` (`board_id, user_id`) và `card_assignees` (`card_id, user_id`) cũng dùng PK ghép.
- **Vì sao `cards` có cả `board_id` lẫn `list_id`?** `list_id` đã suy ra được board, nhưng lưu thêm `board_id` để kiểm tra quyền (và lọc theo board) không cần JOIN sang `lists`. Đánh đổi: dữ liệu có hai nơi, nên service phải giữ chúng khớp nhau (list đích luôn cùng board, xem [bước 6](02-LISTS-CARDS.md#p1-b6)).

> **Kỹ thuật: index duy nhất MỘT PHẦN (partial unique index)**
> - *Vấn đề:* mỗi board có nhiều dòng trong `board_members`, nhưng chỉ **một** dòng có `role = 'owner'`. Ràng buộc `UNIQUE(board_id, role)` sai vì sẽ cấm luôn hai `member`.
> - *Cách làm:* index duy nhất trên `board_members(board_id)` kèm điều kiện `WHERE role = 'owner'`. Chỉ các dòng thoả `WHERE` mới bị tính vào tính duy nhất.
> - *Vì sao:* luật "một owner" được **DB** bảo đảm, kể cả khi sau này có code khác chèn dữ liệu và quên kiểm tra.

> **Kỹ thuật: index duy nhất trên BIỂU THỨC**
> - *Vấn đề:* "Bug" và "bug" phải bị coi là trùng (BR-13).
> - *Cách làm:* index duy nhất trên `labels(board_id, lower(name))`. Index lưu giá trị đã `lower()`, nên so sánh không phân biệt hoa thường.
> - *Cách khác:* kiểm tra bằng `SELECT` trước khi chèn. **Sai** vì hai request đồng thời cùng thấy "chưa có" rồi cùng chèn (race condition). Index chặn được ở cả trường hợp đó, đây là nguyên tắc chung: *để database giữ ràng buộc, code chỉ dịch lỗi của nó sang lỗi HTTP*.

> **Kỹ thuật: cột `DATE` trong thư viện `pg`**
> - *Cạm bẫy:* mặc định `pg` đổi `DATE` thành đối tượng `Date` ở **múi giờ của máy chạy server**. Server ở UTC+7 có thể trả `"2026-11-09"` thành ngày 8 hoặc 9 tuỳ lúc. `dueDate` là *ngày lịch*, không phải thời điểm.
> - *Cách làm:* đăng ký một parser cho kiểu `DATE` (`pg.types.builtins.DATE`) trả nguyên giá trị nhận được, tức chuỗi `YYYY-MM-DD`. Toàn dự án chỉ dùng chuỗi này (khớp quy ước UTC của requirement).

> **Kỹ thuật: interface `Db` dùng chung cho pool và transaction**
> - *Vấn đề:* trong transaction mọi câu SQL phải đi qua **cùng một connection** (`client`), còn ngoài transaction thì dùng `pool`. Không muốn viết mỗi hàm repository hai bản.
> - *Cách làm:* khai báo `interface Db` chỉ có `query`; cả `pool` lẫn `client` đều thoả. Hàm repository nào có thể chạy trong transaction thì nhận `db: Db` (bắt buộc, hoặc tham số cuối mặc định `pool`). Service quyết định chạy trong transaction hay không bằng cách truyền `client` mà `withTransaction` (có sẵn trong `pool.ts`) đưa cho callback.

> **Kỹ thuật: vì sao rate limit phải cấu hình được**
> Bộ giới hạn đăng ký/đăng nhập 20 lần mỗi 15 phút mỗi IP. Test đăng ký hàng chục user từ cùng một IP sẽ bị 429. Đưa số này vào `env` (đúng quy ước CLAUDE.md: biến môi trường qua `env.ts` và `.env.example`) rồi cho test giá trị lớn, thay vì viết `if (test)` rải rác trong code. Bộ giới hạn chung cho `/api` (`RATE_LIMIT_MAX`, mỗi phút) cũng được nâng trong test vì cùng lý do.

**Cạm bẫy**

- Quên `NOT NULL`/`DEFAULT`: `description` (của `boards` và `cards`) mặc định `''` chứ không phải `NULL`; `due_complete` và `is_done` mặc định `false`; `labels.color` mặc định `'#64748B'`.
- `position` phải là `DOUBLE PRECISION` (số thực). Nếu chọn `INTEGER` thì thuật toán [bước 6](02-LISTS-CARDS.md#p1-b6) không chạy được; nếu chọn `NUMERIC` thì `pg` trả về **chuỗi** chứ không phải số.
- `board_members.role` có `CHECK` chỉ nhận `owner` hoặc `member`.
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

<a id="p1-b2"></a>

## Bước 2. Bổ sung tài khoản

**Mục tiêu.** `PATCH /api/auth/me` (đổi tên) và `PATCH /api/auth/me/password` (đổi mật khẩu). Đồng thời dựng bộ **helper test** dùng cho mọi bước sau.

**Làm theo thứ tự**

1. `auth.schema.ts` (thêm cuối file): `updateMeSchema` (`name`: trim, 1–100 ký tự) và `changePasswordSchema` (`currentPassword`: không rỗng; `newPassword`: 8–128 ký tự), kèm kiểm tra "mật khẩu mới phải khác mật khẩu cũ". Export kiểu `UpdateMeInput`, `ChangePasswordInput`.
2. `auth.repository.ts`: giữ `findByEmail`, `findById`, `create`; thêm `updateName(id, name)` (trả user đã sửa hoặc `undefined`) và `updatePasswordHash(id, passwordHash)` (không trả gì).
3. `auth.service.ts`:
   - `updateMe(id, input)`: `updateName` → không có dòng nào thì `NotFoundError` → trả `toPublic(user)`.
   - `changePassword(id, input)`: `findById` → không thấy thì `NotFoundError` → `verifyPassword(currentPassword, hash hiện tại)` sai thì `UnauthorizedError` → `hashPassword(newPassword)` rồi `updatePasswordHash`. Không trả gì.
4. `auth.routes.ts` (mount sẵn ở `/api/auth`), cả hai cần `requireAuth`:
   - `PATCH /me` → 200, user công khai (`toPublic`).
   - `PATCH /me/password` → 204, không body.
5. `tests/helpers.ts`: các hàm dựng dữ liệu cho test. Bước này chỉ cần `app`, `registerUser`, `bearer`, nhưng bản đáp án viết sẵn cả bộ để các bước sau dùng:
   - `app` (một `createApp()` dùng chung), kiểu `TestUser` (`id`, `email`, `name`, `token`).
   - `registerUser(name = "Tester")`: đăng ký qua API với email `<UUID ngẫu nhiên>@example.com`, mật khẩu cố định `password123`; không phải 201 thì ném lỗi; trả `TestUser` (`id` lấy từ `user.id` của response, `token`). `bearer(user)`: object header `Authorization: Bearer <token>`.
   - Gọi API, ném lỗi nếu status không như mong đợi: `createBoard(user, title = "Board")` (đợi 201, trả body), `getBoard(user, boardId)` (đợi 200, trả body), `addMember(owner, boardId, member)` (thêm bằng `member.email`, đợi 201, không trả gì), `createCard(user, listId, title = "Card", extra = {})` (gửi `{ title, ...extra }`, đợi 201, trả body).
   - Đọc thẳng DB theo `position, id`: `listIds(boardId)`, `listTitles(boardId)`, `cardTitles(listId)`.
   - `boardWithLists(user)`: tạo board, trả `{ boardId, todo, doing, done }` (id 3 list mặc định).
   - `dayOffset(days)`: ngày UTC `YYYY-MM-DD` lệch `days` ngày so với hôm nay.
   - `makeLabel(user, boardId, name)`: `POST /api/boards/:id/labels` với `{ name }`, **không** kiểm tra status, trả nguyên response của supertest để test tự xem status.
6. `tests/auth.test.ts` (7 test): đăng ký hợp lệ (201, có token, không lộ `password_hash`); trùng email khác hoa thường (409); sai mật khẩu giống hệt email không tồn tại; `PATCH /auth/me` đổi tên (tên được trim); đổi mật khẩu sai `currentPassword` (401, mật khẩu không đổi); đổi đúng (204, đăng nhập bằng mật khẩu mới được); mật khẩu mới trùng cũ (422).

**Khái niệm cần nắm**

- **Xác thực (authentication)** = bạn là ai (JWT). **Phân quyền (authorization)** = bạn được làm gì ([bước 3](#p1-b3)).
- Đổi mật khẩu **bắt buộc** nhập mật khẩu hiện tại: nếu ai đó mượn được token của bạn thì vẫn không đổi được mật khẩu. Sai mật khẩu hiện tại trả **401** (đã có `UnauthorizedError`), không phải 403.
- Response thành công của đổi mật khẩu là **204 No Content** (không có body).
- JWT là *stateless*: đổi mật khẩu **không** vô hiệu hoá token cũ (BR-16). Đây là chấp nhận có chủ đích ở v1.
- Ba test đầu của `auth.test.ts` kiểm tra hành vi **có sẵn** (đăng ký, đăng nhập) để phủ tiêu chí nghiệm thu 1-3; không cần sửa code cho chúng.

> **Kỹ thuật: kiểm tra chéo hai field bằng Zod `.refine`**
> `newPassword` phải khác `currentPassword` là điều kiện liên quan **hai field**, nên không viết được trong schema của từng field. Dùng `.refine` ở cấp object với `path: ["newPassword"]`. `path` quyết định lỗi 422 gắn vào field nào trong `details`.

> **Kỹ thuật: test độc lập bằng dữ liệu ngẫu nhiên**
> - *Vấn đề:* test ghi vào DB thật. Nếu dùng email cố định thì lần chạy thứ hai sẽ đụng dữ liệu lần đầu; nếu dọn bằng `TRUNCATE` thì các file test chạy song song sẽ xoá dữ liệu của nhau.
> - *Cách làm:* mỗi test tự tạo user với email là UUID ngẫu nhiên và tự tạo board riêng. Không test nào nhìn thấy dữ liệu của test khác, nên không cần dọn dẹp và chạy song song an toàn.

**Cạm bẫy**

- Đừng trả `password_hash` ra ngoài (AUTH-8): service luôn đi qua hàm `toPublic`.
- Quên rằng `PATCH /me` chỉ có 1 field `name` bắt buộc; body rỗng phải là 422 (do `name` thiếu).
- `auth.repository.ts` sửa bằng cách thay cả khối `authRepository`: nhớ giữ lại ba hàm cũ.

**Tự kiểm tra (review)**

- [ ] Sai `currentPassword` → 401 **và mật khẩu không đổi** (test đăng nhập lại bằng mật khẩu cũ).
- [ ] Đúng → 204; đăng nhập bằng mật khẩu mới được.
- [ ] Mật khẩu mới trùng cũ → 422.
- [ ] `PATCH /auth/me` trả tên đã trim.
- [ ] Không có chỗ nào log mật khẩu.
- [ ] `pnpm test`: 19 test.

---

<a id="p1-b3"></a>

## Bước 3. Boards, thành viên và cổng phân quyền

**Mục tiêu.** CRUD board, quản lý thành viên, và hàm `requireBoardMember` mà **mọi bước sau** sẽ gọi. Đây là bước quan trọng nhất về bảo mật.

**Làm theo thứ tự**

1. `src/lib/position.ts`: chỉ cần hằng `POSITION_STEP = 1024` ([bước 4](02-LISTS-CARDS.md#p1-b4), [6](02-LISTS-CARDS.md#p1-b6) sẽ thêm hàm).
2. `boards.schema.ts`:
   - Param: `boardIdParamSchema` (`id`), `memberParamSchema` (`id`, `userId`), đều là UUID.
   - `createBoardSchema`: `title` (trim, 1–100), `description` (trim, tối đa 2000, mặc định `""`).
   - `updateBoardSchema`: cả hai field tuỳ chọn, **không** default, phải có ít nhất một field.
   - `addMemberSchema`: `email` hợp lệ, đổi về chữ thường.
   - Kiểu `CreateBoardInput`, `UpdateBoardInput`, `AddMemberInput`.
3. `boards.repository.ts`: kiểu `Role` (`"owner" | "member"`), `BoardRow`, `BoardWithRoleRow` (thêm `role`, `member_count`), `MemberRow` (`user_id`, `name`, `email`, `role`, `joined_at`); hằng `DEFAULT_LISTS` (`To Do`, `Doing`, `Done`). Đối tượng `boardsRepository`:
   - Nhận `db` (dùng trong transaction): `create(db, title, description)`, `addMember(db, boardId, userId, role)`, `createDefaultLists(db, boardId)`, `countBoardsOfUser(db, userId)`, `removeAssigneesOfUser(db, boardId, userId)` (gỡ user khỏi `card_assignees` của mọi card **thuộc board này**), `removeMember(db, boardId, userId)`.
   - `findRole(boardId, userId, db = pool)`: role hoặc `undefined`.
   - Dùng `pool`: `countMembers(boardId)`, `listForUser(userId)` (board user tham gia kèm `role` và `member_count` bằng subquery đếm, mới nhất trước, tối đa 50), `findById(id)`, `update(id, title, description)` (ghi cả hai cột và `updated_at = now()`), `remove(id)`, `listMembers(boardId)` (owner đứng đầu, rồi theo `joined_at`), `findMember(boardId, userId)`.
4. `board-access.ts`:
   - `requireBoardMember(boardId, userId)`: `findRole`; không có → `NotFoundError`; có → trả `Role`.
   - `requireBoardOwner(boardId, userId)`: gọi `requireBoardMember`, role khác `owner` → `ForbiddenError`; không trả gì.
5. `boards.service.ts`: hằng `PG_UNIQUE_VIOLATION = "23505"`; hàm đổi sang camelCase `toBoardDto` (`id`, `title`, `description`, `createdAt`, `updatedAt`), `toListItemDto` (thêm `role`, `memberCount`), `toMemberDto` (`userId`, `name`, `email`, `role`, `joinedAt`). Đối tượng `boardsService`:
   - `create(userId, input)`: **trong một transaction**: `countBoardsOfUser` ≥ `LIMITS.boardsPerUser` → `LimitExceededError` → `create` → `addMember` (owner) → `createDefaultLists`. Trả board kèm `role: "owner"`, `memberCount: 1`.
   - `list(userId)`: `listForUser` → `toListItemDto`.
   - `get(boardId, userId)` (bản tạm): `requireBoardMember` → `findById` và `listMembers` song song → không có board thì `NotFoundError`. Trả board + `role` + `members` (`userId`, `name`, `email`, `role`).
   - `update(boardId, userId, input)`: `requireBoardOwner` → `findById` (không có thì `NotFoundError`) → gộp field (`input.x ?? board.x`) → `update` (không có dòng thì `NotFoundError`) → `toBoardDto`.
   - `remove(boardId, userId)`: `requireBoardOwner` → `remove` (cascade lo phần còn lại).
   - `listMembers(boardId, userId)`: `requireBoardMember` → `listMembers` → `toMemberDto`.
   - `addMember(boardId, userId, input)`: xem hộp kỹ thuật bên dưới.
   - `removeMember(boardId, callerId, targetId)`: xem hộp "thứ tự kiểm tra".
6. `boards.routes.ts` (`boardsRouter`, mọi route cần `requireAuth`, đường dẫn đầy đủ; param `:id` đọc bằng `boardIdParamSchema`, riêng route xoá thành viên đọc `:id` + `:userId` bằng `memberParamSchema`):

   | Route | Thành công |
   | --- | --- |
   | `GET /boards` | 200, mảng board (có `role`, `memberCount`) |
   | `POST /boards` | 201, board vừa tạo |
   | `GET /boards/:id` | 200 |
   | `PATCH /boards/:id` | 200, board đã sửa |
   | `DELETE /boards/:id` | 204 |
   | `GET /boards/:id/members` | 200, mảng thành viên |
   | `POST /boards/:id/members` | 201, thành viên vừa thêm |
   | `DELETE /boards/:id/members/:userId` | 204 |

7. `src/app.ts`: import `boardsRouter`, mount ở `/api` (sau `/api/auth` và `/api/courses`).
8. `tests/boards.test.ts` (9 test, xem checklist cuối bước).

**Khái niệm cần nắm**

- **Che giấu sự tồn tại (BR-1).** Người không phải thành viên nhận **404** chứ không phải 403. Nếu trả 403 thì kẻ lạ biết "board này có tồn tại". Resource không tồn tại cũng 404 nên hai trường hợp không phân biệt được.
- **Một cổng duy nhất.** Mọi service gọi `requireBoardMember(boardId, userId)` đầu tiên. Quên gọi ở một route = lỗ hổng. Vì thế nó nằm ở một hàm dùng chung chứ không viết lặp.
- **Vai trò.** `owner` quản trị board; `member` làm việc với list/card/label. `requireBoardOwner` = `requireBoardMember` + kiểm tra role (member bị **403**: họ đã biết board tồn tại nên 403 là đúng).

> **Kỹ thuật: transaction (BR-3, NFR-4)**
> - *Vấn đề:* tạo board gồm 3 việc: INSERT board, INSERT owner, INSERT 3 list. Nếu việc thứ hai lỗi thì còn lại một board mồ côi không ai sở hữu.
> - *Cách làm:* `withTransaction(async (db) => {...})`: `BEGIN` → chạy → `COMMIT`; có lỗi thì `ROLLBACK` tất cả. **Mọi** câu SQL trong đó phải dùng `db` (client của transaction), nếu lỡ dùng `pool` thì câu đó chạy ngoài transaction. Kiểm tra giới hạn 50 board cũng nằm trong transaction, đếm bằng `db`.
> - *Quy tắc:* thao tác ghi **nhiều dòng/nhiều bảng** thì dùng transaction; ghi một dòng thì không cần.

> **Kỹ thuật: tạo 3 list bằng một câu INSERT**
> `createDefaultLists` dùng `INSERT ... SELECT ... FROM unnest(mảng tên) WITH ORDINALITY`: biến mảng `DEFAULT_LISTS` thành 3 dòng kèm số thứ tự 1,2,3; nhân với `POSITION_STEP` ra position 1024/2048/3072. Một lần gọi DB thay vì ba.

> **Kỹ thuật: "kiểm tra rồi mới chèn" luôn có race (`addMember`)**
> Thứ tự trong `addMember`:
> 1. `requireBoardOwner` (không phải thành viên 404, member 403).
> 2. `authRepository.findByEmail`: không có tài khoản → 404.
> 3. `findRole` của người đó: đã là thành viên → `ConflictError` (409).
> 4. `countMembers` ≥ `LIMITS.membersPerBoard` → `LimitExceededError`.
> 5. Trong transaction: `countBoardsOfUser` của **người được thêm** ≥ `LIMITS.boardsPerUser` → `LimitExceededError`; rồi `addMember` với role `member`.
> 6. `findMember` (không thấy thì `NotFoundError`) → trả `toMemberDto` (201).
>
> Hai request cùng lúc vẫn có thể cùng lọt qua bước 3 rồi cùng chèn. Vì vậy bước 5 nằm trong `try/catch`: gặp mã Postgres `23505` (unique violation, từ PK `(board_id, user_id)`) thì đổi thành `ConflictError`. PK mới là hàng rào thật; việc kiểm tra trước chỉ để trả lỗi sớm, rõ ràng.

> **Kỹ thuật: thứ tự kiểm tra khi xoá thành viên (mục 5.6)**
> Bốn điều kiện trong `removeMember` phải xét **theo đúng thứ tự** thì mã lỗi mới đúng:
> 1. Người gọi không phải thành viên → 404 (`requireBoardMember`).
> 2. Người gọi xoá *người khác* mà không phải owner → 403.
> 3. Người bị xoá không ở trong board (`findRole` rỗng) → 404.
> 4. Người bị xoá là owner → 403 (owner không rời được).
>
> Xoá xong còn phải bỏ giao việc của người đó **trong board này** (BR-5): `removeAssigneesOfUser` rồi `removeMember`, cả hai trong một transaction.

> **Cạm bẫy Zod: `.partial()` kết hợp `.default()`**
> Nếu viết `createSchema.partial()` cho PATCH trong khi `description` có `.default("")`, Zod vẫn **điền `""`** cho field vắng mặt, tức PATCH `{title}` sẽ âm thầm xoá mô tả cũ. (Module `courses` có sẵn đang mắc đúng lỗi này.) Cách tránh: viết schema update riêng, mọi field là `.optional()` và **không** `.default()`, thêm `.refine` đòi ít nhất một field.

**Cạm bẫy**

- `board_members.role` phải khớp kiểu `Role` trong TypeScript (`"owner" | "member"`).
- `memberCount` trong danh sách board: dùng subquery `count(*)::int`, đừng lấy cả danh sách thành viên rồi đếm trong JS.
- Giới hạn BR-9: 50 board mỗi user (khi tạo board **và** khi bị thêm vào board), 20 thành viên mỗi board.
- `GET /boards/:id` ở bước này chỉ trả thông tin + thành viên. [Bước 7](02-LISTS-CARDS.md#p1-b7) mới mở rộng thành cả bảng.

**Tự kiểm tra (review)**

- [ ] Tạo board: người tạo là owner, đúng 3 list `To Do`, `Doing`, `Done` với position 1024/2048/3072.
- [ ] Ma trận 2.1: người ngoài `GET` board → 404; member `PATCH`/`DELETE` board, thêm thành viên → 403; member xoá người khác → 403; owner xoá member → 204.
- [ ] Thêm Binh bằng email: Binh thấy board trong `GET /boards` với `role: "member"`, `memberCount: 2`. Email chưa đăng ký → 404; đã là thành viên → 409.
- [ ] Thành viên thứ 21 → 409 `LIMIT_EXCEEDED`.
- [ ] Owner không rời được (403). (Member tự rời được, 204: test ở [bước 8](03-LABELS-CHECKLIST-FILTER.md#p1-b8).)
- [ ] `PATCH` board chỉ đổi field được gửi; body rỗng → 422.
- [ ] Tạo board thất bại giữa chừng thì không còn board mồ côi (đọc lại code: mọi SQL trong `withTransaction` dùng `db`).
- [ ] Không có câu SQL nối chuỗi với dữ liệu người dùng.
- [ ] `pnpm test`: 28 test.

---

<a id="loi-hay-gap"></a>

# LỖI HAY GẶP (BƯỚC 0–3)

| Triệu chứng | Nguyên nhân thường gặp |
| --- | --- |
| Test báo `relation "boards" does not exist` | Chưa có file test nào gọi `migrate()`, hoặc `app_test` chưa được tạo ([Bước 0](#buoc-0)). |
| Test báo `database "app_test" does not exist` | Chưa chạy lệnh `CREATE DATABASE app_test` ở [Bước 0](#buoc-0). |
| `429 Too Many Requests` trong test | Thiếu `AUTH_RATE_LIMIT_MAX`/`RATE_LIMIT_MAX` lớn trong `vitest.config.mts` ([Bước 1](#p1-b1)). |
| `dueDate` lệch một ngày | Quên parser cho kiểu `DATE` ở `pool.ts` ([Bước 1](#p1-b1)). |
| `memberCount`/`count` là chuỗi `"3"` thay vì số `3` | Thiếu `::int` sau `count(*)`. |
| PATCH xoá mất `description` | Dùng `.partial()` trên schema có `.default()` ([Bước 3](#p1-b3)). |
| Biome báo format sau khi dán code | Chạy `pnpm check:fix`. |

---

# PHẦN 2. CODE ĐÁP ÁN (copy chạy được)

Mở phần này **sau khi** bạn tự làm xong bước tương ứng ở Phần 1. Cách đọc (tạo file, thay đoạn, thêm sau đoạn): xem [README → Cách đọc Phần 2](README.md#cach-doc-phan-2).

---

<a id="p2-b1"></a>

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

**Thay** đoạn bắt đầu bằng `// Stricter limit on credential endpoints to slow brute force.` bằng:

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
  - Thư mục `./migrations` đã được mount trực tiếp vào container `api`. Khi container boot, `src/server.ts` tự động gọi `await migrate();`.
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

<a id="p2-b2"></a>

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
};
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

<a id="p2-b3"></a>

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
- `removeMember`: bốn bước kiểm tra theo đúng thứ tự đã nêu ở [Phần 1](#p1-b3).
- `get` ở bước này là **bản tạm**, [bước 7](02-LISTS-CARDS.md#p2-b7) sẽ thay.

**Chạy kiểm tra:** bản đáp án 28 test.

---

[← README](README.md) · [02: Lists, cards, kéo thả →](02-LISTS-CARDS.md)
