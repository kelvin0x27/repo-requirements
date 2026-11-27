# Task Board (kiểu Trello) — Yêu cầu Backend

Phiên bản 2.0 · Phạm vi: REST API quản lý công việc theo nhóm, mô hình Board → List → Card · Đối tượng đọc: lập trình viên backend và agent sinh code

Tài liệu này mô tả **server phải làm gì**, không mô tả giao diện. Mọi thứ được xây trên stack hiện có (Node 22, Express 5, PostgreSQL qua `pg`, TypeScript, Zod, JWT) và theo quy ước hiện có (xem `CLAUDE.md`): `routes → service → repository`, SQL chỉ nằm trong repository, lỗi ném bằng các lớp con của `AppError`, body request được validate bằng Zod.

Tên field, endpoint, mã lỗi và giá trị enum giữ nguyên tiếng Anh. Các từ **PHẢI**, **KHÔNG ĐƯỢC**, **NÊN**, **CÓ THỂ** hiểu theo nghĩa của RFC 2119 (bắt buộc, cấm, khuyến nghị, tuỳ chọn).

---

## 1. Tổng quan

Giống Trello ở mức cốt lõi:

- Người dùng tạo **Board** (bảng làm việc) và **mời người khác** vào board đó.
- Board có nhiều **List** (cột), ví dụ "To Do", "Doing", "Done". Thứ tự các cột sắp xếp được.
- Mỗi List có nhiều **Card** (thẻ việc). Card **kéo thả** được trong một List hoặc sang List khác; thứ tự được lưu lại.
- Card có tiêu đề, mô tả, hạn chót, **label** (nhãn màu của board), **người được giao** (assignees, lấy từ thành viên board) và **checklist** (danh sách việc con).
- Mọi thành viên của board thấy cùng một dữ liệu và cùng chỉnh sửa được card.

```mermaid
flowchart TD
    U["User"] -->|"creates / is invited"| B["Board"]
    B --> L1["List: To Do"]
    B --> L2["List: Doing"]
    B --> L3["List: Done"]
    L1 --> C1["Card A"]
    L1 --> C2["Card B"]
    L2 --> C3["Card C"]
    C3 --> CL["Checklist items"]
    C3 --> LB["Labels (from board)"]
    C3 --> AS["Assignees (board members)"]
    B --> M["Members: owner + members"]
```

### 1.1 Trong phạm vi

| Mảng | Gồm |
| --- | --- |
| Tài khoản | Đăng ký, đăng nhập, xem hồ sơ, đổi tên, đổi mật khẩu |
| Board | Tạo, xem, đổi tên, xoá; danh sách board của tôi |
| Thành viên | Thêm thành viên bằng email, xem danh sách, xoá thành viên, rời board |
| List | Tạo, đổi tên, kéo thả đổi thứ tự, xoá |
| Card | Tạo, xem, sửa, xoá, kéo thả (trong list và sang list khác), hạn chót, đánh dấu hoàn thành hạn |
| Label | Label theo từng board: CRUD, gắn/gỡ cho card |
| Assignee | Giao/bỏ giao card cho thành viên board |
| Checklist | Việc con trong card: tạo, đổi tên, tick, xoá, tiến độ |
| Tìm kiếm | Lọc card trong một board theo người được giao, label, hạn chót, từ khoá |
| Nền tảng | Validate, lỗi nhất quán, giới hạn tốc độ, request ID, health check, OpenAPI |

### 1.2 Ngoài phạm vi (KHÔNG làm)

Workspace/tổ chức bên trên board, mời bằng link hoặc email gửi đi, lời mời chờ chấp nhận, comment, file đính kèm, lịch sử hoạt động (activity log), archive, template board, ảnh nền board, power-up, nhiều checklist trong một card, card lặp lại, thông báo hoặc email, cập nhật realtime (client tự tải lại), chuyển quyền owner, refresh token, quên mật khẩu qua email, OAuth/mạng xã hội, xoá tài khoản.

### 1.3 Thuật ngữ

| Thuật ngữ | Ý nghĩa |
| --- | --- |
| Board | Bảng làm việc. Có đúng một **owner** và không hoặc nhiều **member**. |
| Owner | Người tạo board. Có quyền quản trị board và thành viên. |
| Member | Người được owner thêm vào board. Làm việc với list, card, label nhưng không quản trị board. |
| List | Một cột trong board, chứa các card theo thứ tự. |
| Card | Một đầu việc nằm trong đúng một list. |
| Position | Số thực quyết định thứ tự (nhỏ đứng trước) của list trong board, hoặc card trong list. |
| Quá hạn (overdue) | Card có `dueDate` trước ngày hôm nay (UTC) **và** `dueComplete = false`. |
| Hôm nay (today) | Ngày hiện tại theo **UTC** (`YYYY-MM-DD`). Bản v1 cố ý không hỗ trợ múi giờ. |

---

## 2. Tác nhân và quyền

| Tác nhân | Mô tả |
| --- | --- |
| Anonymous | Chưa đăng nhập. Chỉ gọi được đăng ký, đăng nhập, health, docs. |
| User | Đã đăng nhập nhưng **chưa phải thành viên** của board đó. Không thấy board, không biết board có tồn tại. |
| Member | Thành viên board. |
| Owner | Thành viên có vai trò `owner` (đúng một người mỗi board). |

### 2.1 Ma trận quyền trên một board

| Hành động | Non-member | Member | Owner |
| --- | --- | --- | --- |
| Xem board, list, card, label, danh sách thành viên | 404 | ✔ | ✔ |
| Tạo/sửa/xoá/di chuyển list | 404 | ✔ | ✔ |
| Tạo/sửa/xoá/di chuyển card, checklist, gắn label, giao việc | 404 | ✔ | ✔ |
| Tạo/sửa/xoá label | 404 | ✔ | ✔ |
| Rời board (xoá chính mình) | 404 | ✔ | ✘ (403) |
| Đổi tên board | 404 | 403 | ✔ |
| Xoá board | 404 | 403 | ✔ |
| Thêm thành viên | 404 | 403 | ✔ |
| Xoá thành viên khác | 404 | 403 | ✔ |

Người không phải thành viên luôn nhận **404** (không phải 403) để không lộ board nào tồn tại (BR-1).

---

## 3. Mô hình dữ liệu

### 3.1 Sơ đồ quan hệ thực thể

```mermaid
erDiagram
    USERS ||--o{ BOARD_MEMBERS : joins
    BOARDS ||--o{ BOARD_MEMBERS : has
    BOARDS ||--o{ LISTS : contains
    BOARDS ||--o{ LABELS : defines
    LISTS ||--o{ CARDS : holds
    CARDS ||--o{ CARD_LABELS : tagged
    LABELS ||--o{ CARD_LABELS : applied
    CARDS ||--o{ CARD_ASSIGNEES : assigned
    USERS ||--o{ CARD_ASSIGNEES : works_on
    CARDS ||--o{ CHECKLIST_ITEMS : contains

    USERS {
        uuid id PK
        text email UK
        text password_hash
        text name
        timestamptz created_at
    }
    BOARDS {
        uuid id PK
        text title
        text description
        timestamptz created_at
        timestamptz updated_at
    }
    BOARD_MEMBERS {
        uuid board_id PK, FK
        uuid user_id PK, FK
        text role "owner | member"
        timestamptz joined_at
    }
    LISTS {
        uuid id PK
        uuid board_id FK
        text title
        double position
        timestamptz created_at
    }
    CARDS {
        uuid id PK
        uuid board_id FK
        uuid list_id FK
        text title
        text description
        double position
        date due_date "nullable"
        boolean due_complete
        timestamptz created_at
        timestamptz updated_at
    }
    LABELS {
        uuid id PK
        uuid board_id FK
        text name
        text color "hex, e.g. #3B82F6"
    }
    CARD_LABELS {
        uuid card_id PK, FK
        uuid label_id PK, FK
    }
    CARD_ASSIGNEES {
        uuid card_id PK, FK
        uuid user_id PK, FK
    }
    CHECKLIST_ITEMS {
        uuid id PK
        uuid card_id FK
        text title
        boolean is_done
        timestamptz created_at
    }
```

**Cách đọc sơ đồ**

Mỗi đường nối giữa hai bảng có hai phần: **ký hiệu ở hai đầu** (số lượng) và **chữ trên đường nối** (tên quan hệ).

Ký hiệu hai đầu gọi là *crow's foot* (chân chim), cho biết mỗi bên có bao nhiêu bản ghi:

| Ký hiệu | Viết trong Mermaid | Nghĩa |
| --- | --- | --- |
| `\|\|` (hai gạch song song) | `\|\|` | đúng một |
| `o\|` (vòng tròn + một gạch) | `o\|` | không hoặc một (tuỳ chọn) |
| `o{` (vòng tròn + chân chim) | `o{` hoặc `}o` | không hoặc nhiều |
| `\|{` (một gạch + chân chim) | `\|{` hoặc `}\|` | một hoặc nhiều (ít nhất một) |

Chữ trên đường nối (`joins`, `has`, `contains`, `holds`, `tagged`, `applied`...) chỉ là **động từ mô tả** để đọc cho thành câu. Nó không tạo cột hay ràng buộc nào trong database. Đọc theo mẫu: *bảng bên trái, ký hiệu, động từ, ký hiệu, bảng bên phải*.

| Dòng trong sơ đồ | Đọc thành câu | Hệ quả khi build |
| --- | --- | --- |
| `BOARDS \|\|--o{ LISTS : contains` | Một board chứa không hoặc nhiều list; mỗi list thuộc đúng một board. | `lists.board_id` `NOT NULL`, FK, `ON DELETE CASCADE`. |
| `LISTS \|\|--o{ CARDS : holds` | Một list giữ không hoặc nhiều card; mỗi card nằm trong đúng một list. | `cards.list_id` `NOT NULL`, FK, `ON DELETE CASCADE`. |
| `CARDS \|\|--o{ CHECKLIST_ITEMS : contains` | Một card chứa không hoặc nhiều việc con. | `checklist_items.card_id` `NOT NULL`, FK, `ON DELETE CASCADE`. |
| `USERS \|\|--o{ BOARD_MEMBERS : joins` và `BOARDS \|\|--o{ BOARD_MEMBERS : has` | Hai dòng ghép lại thành quan hệ **nhiều-nhiều** giữa user và board: một user ở nhiều board, một board có nhiều user. | Bảng nối `board_members` có thêm cột `role`. |
| `CARDS ... CARD_LABELS ... LABELS` | Quan hệ nhiều-nhiều giữa card và label. | Bảng nối `card_labels`. |
| `CARDS ... CARD_ASSIGNEES ... USERS` | Quan hệ nhiều-nhiều giữa card và người được giao. | Bảng nối `card_assignees`. |

Với bảng nối, cột vừa là `PK` vừa là `FK`: **FK** đảm bảo chỉ nối những bản ghi có thật, **PK ghép** `(a, b)` đảm bảo không nối trùng một cặp hai lần. Ký hiệu cột: `PK` là khoá chính, `FK` là khoá ngoại, `UK` là giá trị duy nhất. Chữ trong ngoặc kép bên cạnh cột là ghi chú về giá trị cho phép.

### 3.2 Quy tắc bảng

Thêm migration `002_task_board.sql` (không sửa `001_init.sql`). Bảng `users` hiện có được dùng nguyên. Bảng và module `courses` không liên quan, CÓ THỂ xoá trong một thay đổi riêng.

| Bảng | Ràng buộc |
| --- | --- |
| `boards` | `title` NOT NULL. `description` NOT NULL, mặc định `''`. |
| `board_members` | PK ghép `(board_id, user_id)`. FK cả hai `ON DELETE CASCADE`. `role` CHECK thuộc (`owner`,`member`). **UNIQUE index một phần** `(board_id) WHERE role = 'owner'` để mỗi board có tối đa một owner. |
| `lists` | `board_id` FK `ON DELETE CASCADE`. `position` double precision NOT NULL. |
| `cards` | `list_id` FK `ON DELETE CASCADE`. `board_id` FK `ON DELETE CASCADE` (lưu thêm để kiểm tra quyền không cần JOIN; service PHẢI giữ nó khớp với `lists.board_id`). `position` double precision NOT NULL. `due_complete` mặc định `false`. |
| `labels` | `board_id` FK `ON DELETE CASCADE`. UNIQUE index trên `(board_id, lower(name))`. |
| `card_labels` | PK ghép `(card_id, label_id)`. FK cả hai `ON DELETE CASCADE`. |
| `card_assignees` | PK ghép `(card_id, user_id)`. FK cả hai `ON DELETE CASCADE`. |
| `checklist_items` | `card_id` FK `ON DELETE CASCADE`. `is_done` mặc định `false`. |

Index: `board_members(user_id)`, `lists(board_id, position)`, `cards(list_id, position)`, `cards(board_id)`, `card_labels(label_id)`, `card_assignees(user_id)`, `checklist_items(card_id)`.

### 3.3 Quy tắc từng field

| Field | Quy tắc |
| --- | --- |
| `email` | Email hợp lệ, lưu chữ thường, duy nhất. |
| `password` | 8–128 ký tự. Chỉ lưu dạng hash scrypt hiện có. Không bao giờ trả về, không bao giờ ghi log. |
| `name` (user) | Cắt khoảng trắng hai đầu, 1–100 ký tự. |
| `board.title`, `list.title` | Cắt khoảng trắng hai đầu, 1–100 ký tự. |
| `board.description` | Cắt khoảng trắng hai đầu, 0–2000 ký tự, mặc định rỗng. |
| `card.title`, `checklistItem.title` | Cắt khoảng trắng hai đầu, 1–200 ký tự. |
| `card.description` | Cắt khoảng trắng hai đầu, 0–5000 ký tự, mặc định rỗng. |
| `dueDate` | `YYYY-MM-DD` hoặc `null`. Cho phép ngày trong quá khứ. |
| `dueComplete` | boolean. Chỉ có ý nghĩa khi có `dueDate`. |
| `label.name` | Cắt khoảng trắng hai đầu, 1–30 ký tự, duy nhất trong board, không phân biệt hoa thường. |
| `label.color` | `#RRGGBB` (hex 6 chữ số), mặc định `#64748B`. |
| `position` | Số thực do **server** tính (xem BR-8), client không gửi trực tiếp. |
| ID | UUID. ID sai định dạng trong path là lỗi validate (422), không phải 404. |
| Thời gian | Chuỗi ISO 8601 UTC trong response. |

---

## 4. Quy tắc nghiệp vụ

| ID | Quy tắc |
| --- | --- |
| BR-1 | **Chỉ thành viên mới thấy board.** Mọi truy cập vào board hoặc thứ nằm trong board (list, card, label, checklist) của người **không phải thành viên** PHẢI trả **404**, không phải 403. Resource không tồn tại cũng trả 404, nên không phân biệt được hai trường hợp. |
| BR-2 | **Quyền theo vai trò.** Theo ma trận ở mục 2.1. Thành viên thường làm việc trên owner-only thì trả **403** `FORBIDDEN`. |
| BR-3 | **Tạo board** tạo luôn: dòng `boards`, dòng `board_members` với vai trò `owner` cho người tạo, và 3 list mặc định "To Do", "Doing", "Done". Cả ba việc nằm trong **một transaction**. |
| BR-4 | **Thêm thành viên bằng email.** Owner nhập email, user đó PHẢI đã có tài khoản; được thêm **ngay lập tức** (không có lời mời chờ chấp nhận). Email chưa đăng ký → 404 `NOT_FOUND`. Đã là thành viên → 409 `CONFLICT`. Người mới có vai trò `member`. |
| BR-5 | **Xoá thành viên.** Owner xoá được bất kỳ member nào. Member tự rời board được bằng cách xoá chính mình. Owner **không** rời được (403): muốn bỏ board thì xoá board. Khi một người rời hoặc bị xoá, mọi dòng `card_assignees` của họ **trong board đó** bị xoá; các card của họ vẫn còn. |
| BR-6 | **Xoá board** xoá toàn bộ list, card, label, checklist và thành viên của nó. **Xoá list** xoá mọi card trong list đó. **Xoá card** xoá checklist, liên kết label và assignee của nó. **Xoá label** gỡ nó khỏi mọi card nhưng không xoá card. |
| BR-7 | **Mọi thứ trong một board thuộc cùng board đó.** Card chỉ chuyển được sang list của **cùng board**; label gắn vào card phải thuộc **cùng board** với card; người được giao phải là **thành viên** của board. Vi phạm → 404 (list/label không tìm thấy trong board này) hoặc 422 (user không phải thành viên, kèm thông báo rõ). |
| BR-8 | **Thứ tự bằng position số thực.** List sắp theo `position` trong board, card sắp theo `position` trong list (tăng dần). Cơ chế chi tiết ở mục 5.4. Client chỉ nói "đặt trước phần tử nào", server tính `position`. |
| BR-9 | **Giới hạn.** Tối đa 20 list mỗi board, 200 card mỗi list, 20 thành viên mỗi board, 20 label mỗi board, 10 label mỗi card, 10 người được giao mỗi card, 50 việc checklist mỗi card, 50 board mỗi user (tính theo số board user là thành viên). Vượt giới hạn trả 409 `LIMIT_EXCEEDED`. |
| BR-10 | **Quá hạn là giá trị tính ra**, không lưu: `dueDate < today(UTC) AND dueComplete = false`. Card không có `dueDate` thì không bao giờ quá hạn. Đặt `dueDate = null` thì `dueComplete` tự về `false`. |
| BR-11 | **Checklist độc lập với card.** Tick hết việc con không tự đổi `dueComplete` hay chuyển list, và ngược lại. Tiến độ chỉ mang tính thông tin. |
| BR-12 | **Idempotent.** Gắn cùng label hai lần, giao cùng người hai lần: không lỗi, không trùng (204). Gỡ thứ chưa gắn: không lỗi (204). |
| BR-13 | **Trùng tên label** trong cùng board (không phân biệt hoa thường) trả 409 `CONFLICT`. Đổi tên label thành đúng tên hiện tại của nó thì được phép. |
| BR-14 | **Cập nhật một phần.** `PATCH` chỉ đổi các field được gửi. Body rỗng là lỗi validate (422). `description` và `dueDate` xoá được bằng `""` và `null`. |
| BR-15 | **Lỗi đăng nhập không tiết lộ sai ở đâu.** Sai email và sai mật khẩu trả cùng thông báo 401 và mất thời gian tương đương (cơ chế dummy hash hiện có). |
| BR-16 | **Đổi mật khẩu** yêu cầu mật khẩu hiện tại. Token cũ dùng được đến khi hết hạn (JWT stateless, không thu hồi). **Đăng xuất** là việc của client. |
| BR-17 | **Ghi đè đồng thời: người ghi sau thắng.** Hai người sửa cùng một card cùng lúc thì không có khoá hay phiên bản; lần ghi cuối cùng được giữ. Chấp nhận ở v1. |

---

## 5. Luồng xử lý

### 5.1 Xác thực

```mermaid
sequenceDiagram
    autonumber
    actor C as Client
    participant API as API
    participant DB as PostgreSQL

    C->>API: POST /api/auth/register {email, password, name}
    API->>API: Validate body (Zod)
    API->>DB: INSERT user (scrypt hash)
    alt email already exists
        DB-->>API: unique violation
        API-->>C: 409 CONFLICT
    else created
        API-->>C: 201 {user, token}
    end

    C->>API: POST /api/auth/login {email, password}
    API->>DB: SELECT user by email
    API->>API: verify password (dummy hash if no user)
    alt invalid
        API-->>C: 401 UNAUTHORIZED
    else valid
        API-->>C: 200 {user, token}
    end

    C->>API: GET /api/boards (Authorization: Bearer token)
    API->>API: verify JWT (HS256, not expired)
    alt missing / invalid / expired
        API-->>C: 401 UNAUTHORIZED
    else ok
        API-->>C: 200 boards of this user
    end
```

### 5.2 Mọi request đụng tới board

```mermaid
flowchart TD
    A[Request] --> B{Bearer token valid?}
    B -- no --> E1[401 UNAUTHORIZED]
    B -- yes --> C{Body / query / params valid?}
    C -- no --> E2[422 VALIDATION_ERROR]
    C -- yes --> R["Find the board of the target resource (list, card, label... to board_id)"]
    R --> D{"Resource exists AND user is a member of its board?"}
    D -- no --> E3[404 NOT_FOUND]
    D -- yes --> F{"Action needs owner? and user is only member?"}
    F -- yes --> E4[403 FORBIDDEN]
    F -- no --> G{"Business rule OK? limits, duplicates, same-board"}
    G -- no --> E5[409 CONFLICT / LIMIT_EXCEEDED / 422]
    G -- yes --> H[Do the work in repository]
    H --> I[2xx response]
```

Cách làm gọn nhất: viết **một hàm dùng chung** `requireBoardMember(boardId, userId)` trả về vai trò hoặc ném 404, rồi mọi service gọi nó trước khi làm gì khác. Với list/card/label/checklist, repository lấy `board_id` của resource trước (một truy vấn), rồi gọi hàm trên.

### 5.3 Tạo board và thêm thành viên

```mermaid
sequenceDiagram
    autonumber
    actor O as Owner
    participant S as Service
    participant DB as PostgreSQL

    O->>S: POST /api/boards {title}
    S->>DB: BEGIN
    S->>DB: INSERT board
    S->>DB: INSERT board_members (owner)
    S->>DB: INSERT 3 default lists (positions 1024, 2048, 3072)
    S->>DB: COMMIT
    S-->>O: 201 board

    O->>S: POST /api/boards/:id/members {email}
    S->>DB: requireBoardMember + role = owner?
    alt not owner
        S-->>O: 403 FORBIDDEN
    else owner
        S->>DB: SELECT user by email
        alt no such user
            S-->>O: 404 NOT_FOUND
        else found
            S->>DB: INSERT board_members (member)
            alt already member
                S-->>O: 409 CONFLICT
            else added
                S-->>O: 201 member
            end
        end
    end
```

### 5.4 Kéo thả: tính position

Client không bao giờ gửi `position`. Client gửi **list đích** và **card đứng ngay sau vị trí thả** (`beforeCardId`; bỏ trống = thả xuống cuối list). Server tính `position`:

```mermaid
flowchart TD
    S["POST /cards/:id/move {listId, beforeCardId?}"] --> V{"Target list in the same board? beforeCardId in that list?"}
    V -- no --> X["404 NOT_FOUND"]
    V -- yes --> Q{"beforeCardId given?"}
    Q -- "no (drop at end)" --> E["position = last.position + 1024 (or 1024 if list empty)"]
    Q -- yes --> P["prev = card right before target in list (ignoring the moving card)"]
    P --> F{"prev exists?"}
    F -- "no (drop at top)" --> T["position = target.position / 2"]
    F -- yes --> M["position = (prev.position + target.position) / 2"]
    E --> G{"gap too small? (less than 0.001)"}
    T --> G
    M --> G
    G -- yes --> Z["renumber the whole list 1024, 2048, 3072... then recompute"]
    G -- no --> U["UPDATE card SET list_id, position"]
    Z --> U
    U --> OK["200 card"]
```

Ví dụ: list có 3 card ở position 1024, 2048, 3072. Thả card mới vào giữa card 1 và card 2 → position `(1024 + 2048) / 2 = 1536`. Chỉ **một dòng** bị ghi lại (không phải cả list). Sau nhiều lần chèn liên tiếp vào cùng một khe, khoảng cách nhỏ dần; khi nhỏ hơn 0.001 thì server đánh số lại cả list (hiếm gặp).

Tạo card hoặc list mới luôn đặt ở **cuối** (`last.position + 1024`). Di chuyển **list** trong board dùng cùng cách với `POST /lists/:id/move {beforeListId?}`. Thả card vào đúng chỗ nó đang đứng là hợp lệ (không đổi gì quan trọng, trả 200).

### 5.5 Xem cả board (một lần gọi)

```mermaid
flowchart LR
    G["GET /boards/:id"] --> M{"member?"}
    M -- no --> N["404"]
    M -- yes --> Q1["query 1: board + members"]
    Q1 --> Q2["query 2: lists ORDER BY position"]
    Q2 --> Q3["query 3: cards of the board ORDER BY position"]
    Q3 --> Q4["query 4: labels of board, card_labels, card_assignees, checklist counts"]
    Q4 --> R["assemble: lists[] each with cards[]"]
```

Đây là endpoint client gọi nhiều nhất (mở bảng). Phải dùng **số truy vấn cố định** (không phụ thuộc số card), không N+1 (NFR-3).

### 5.6 Xoá thành viên

```mermaid
sequenceDiagram
    autonumber
    actor A as Caller
    participant S as Service
    participant DB as PostgreSQL

    A->>S: DELETE /api/boards/:id/members/:userId
    S->>DB: requireBoardMember (404 if caller not a member)
    alt target is the owner
        S-->>A: 403 FORBIDDEN
    else caller removes someone else and is not owner
        S-->>A: 403 FORBIDDEN
    else allowed (owner removes member, or member removes self)
        S->>DB: BEGIN
        S->>DB: DELETE card_assignees of that user on cards of this board
        S->>DB: DELETE board_members row
        S->>DB: COMMIT
        S-->>A: 204
    end
```

---

## 6. Yêu cầu chức năng

Mỗi yêu cầu có mã để theo dõi trong test và pull request.

### 6.1 Tài khoản (AUTH)

| ID | Yêu cầu |
| --- | --- |
| AUTH-1 | `POST /api/auth/register` tạo user và trả `201 {user, token}`. Trùng email → 409. |
| AUTH-2 | `POST /api/auth/login` trả `200 {user, token}`. Sai thông tin → 401 (BR-15). |
| AUTH-3 | `GET /api/auth/me` trả user hiện tại. |
| AUTH-4 | `PATCH /api/auth/me` cập nhật `name`. |
| AUTH-5 | `PATCH /api/auth/me/password` với `{currentPassword, newPassword}`. Sai mật khẩu hiện tại → 401. Mật khẩu mới 8–128 ký tự và khác mật khẩu hiện tại (nếu không → 422). Trả 204. |
| AUTH-6 | Đăng ký và đăng nhập bị giới hạn tốc độ chặt hơn phần còn lại (limiter hiện có: 20 request mỗi 15 phút mỗi IP). |
| AUTH-7 | Token là JWT HS256, hết hạn theo `JWT_EXPIRES_IN`, payload chỉ có `sub` (id user) và `email`. |
| AUTH-8 | Response về user không bao giờ chứa `password_hash`. |

### 6.2 Board (BOARD)

| ID | Yêu cầu |
| --- | --- |
| BOARD-1 | `POST /api/boards` tạo board `{title, description?}` theo BR-3. Trả `201` kèm board. |
| BOARD-2 | `GET /api/boards` liệt kê các board mà user là thành viên, mới nhất trước, mỗi board có `role` của user và `memberCount`. Không phân trang (tối đa 50). |
| BOARD-3 | `GET /api/boards/:id` trả toàn bộ board: thông tin, thành viên, label, và `lists[]` đã sắp xếp, mỗi list có `cards[]` đã sắp xếp (dạng tóm tắt, mục 7.2). |
| BOARD-4 | `PATCH /api/boards/:id` đổi `title` và/hoặc `description`. **Chỉ owner.** |
| BOARD-5 | `DELETE /api/boards/:id` xoá board (BR-6). **Chỉ owner.** Trả 204. |

### 6.3 Thành viên (MEMBER)

| ID | Yêu cầu |
| --- | --- |
| MEMBER-1 | `GET /api/boards/:id/members` liệt kê thành viên (id, name, email, role, joinedAt), owner đứng đầu. |
| MEMBER-2 | `POST /api/boards/:id/members` với `{email}` thêm thành viên (BR-4). **Chỉ owner.** Trả `201` kèm member. |
| MEMBER-3 | `DELETE /api/boards/:id/members/:userId` xoá thành viên hoặc tự rời (BR-5). Trả 204. |

### 6.4 List (LIST)

| ID | Yêu cầu |
| --- | --- |
| LIST-1 | `POST /api/boards/:id/lists` tạo list `{title}`, đặt ở cuối. Quá 20 → 409 `LIMIT_EXCEEDED`. |
| LIST-2 | `PATCH /api/lists/:id` đổi `title`. |
| LIST-3 | `POST /api/lists/:id/move` với `{beforeListId?}` đổi thứ tự list (mục 5.4). `beforeListId` phải thuộc cùng board. |
| LIST-4 | `DELETE /api/lists/:id` xoá list và mọi card trong đó (BR-6). Trả 204. |

### 6.5 Card (CARD)

| ID | Yêu cầu |
| --- | --- |
| CARD-1 | `POST /api/lists/:id/cards` tạo card. Bắt buộc `title`. Tuỳ chọn `description`, `dueDate`. Đặt ở cuối list. Quá 200 card/list → 409 `LIMIT_EXCEEDED`. Trả 201. |
| CARD-2 | `GET /api/cards/:id` trả card đầy đủ: thông tin, `labels[]`, `assignees[]`, `checklistItems[]`, `progress` (mục 7.2). |
| CARD-3 | `PATCH /api/cards/:id` đổi `title`, `description`, `dueDate`, `dueComplete` (BR-10, BR-14). Không đổi list/vị trí ở đây. |
| CARD-4 | `POST /api/cards/:id/move` với `{listId, beforeCardId?}` kéo thả card (mục 5.4), trong cùng list hoặc sang list khác của cùng board. Trả card sau khi chuyển. |
| CARD-5 | `DELETE /api/cards/:id` xoá card (BR-6). Trả 204. |
| CARD-6 | `GET /api/boards/:id/cards` lọc card trong một board (mục 7.3). Trả danh sách phẳng, mỗi card có `listId`. |
| CARD-7 | Mọi response card có `isOverdue` (boolean) theo BR-10. |

### 6.6 Label, người được giao, checklist (LABEL, ASSIGN, CHECK)

| ID | Yêu cầu |
| --- | --- |
| LABEL-1 | `GET /api/boards/:id/labels` liệt kê label của board, sắp theo tên. |
| LABEL-2 | `POST /api/boards/:id/labels` tạo label `{name, color?}`. Trùng tên → 409. Quá giới hạn → 409 `LIMIT_EXCEEDED`. |
| LABEL-3 | `PATCH /api/labels/:id` đổi `name` và/hoặc `color`. |
| LABEL-4 | `DELETE /api/labels/:id` xoá label và gỡ khỏi các card (BR-6). Trả 204. |
| LABEL-5 | `PUT /api/cards/:id/labels/:labelId` gắn label (idempotent, BR-7, BR-12). Trả 204. |
| LABEL-6 | `DELETE /api/cards/:id/labels/:labelId` gỡ label (BR-12). Trả 204. |
| ASSIGN-1 | `PUT /api/cards/:id/assignees/:userId` giao card cho một thành viên board (BR-7, BR-12). Trả 204. |
| ASSIGN-2 | `DELETE /api/cards/:id/assignees/:userId` bỏ giao (BR-12). Trả 204. |
| CHECK-1 | `POST /api/cards/:id/checklist-items` tạo việc con `{title}`, đặt ở cuối. Quá 50 → 409 `LIMIT_EXCEEDED`. Trả 201. |
| CHECK-2 | `PATCH /api/checklist-items/:itemId` đổi `title` và/hoặc `isDone`. |
| CHECK-3 | `DELETE /api/checklist-items/:itemId` xoá việc con. Trả 204. |
| CHECK-4 | Việc con sắp theo `createdAt` tăng dần. Tiến độ: `progress = {done, total, percent}` với `percent = round(done / total * 100)`, hoặc `null` khi không có việc con. |

### 6.7 Nền tảng (PLAT)

| ID | Yêu cầu |
| --- | --- |
| PLAT-1 | Mọi lỗi dùng khuôn hiện có `{ "error": { "code", "message", "details?" } }` (mục 8). |
| PLAT-2 | Mọi route được mô tả trong `src/docs/openapi.ts`, request body sinh từ chính các schema Zod. |
| PLAT-3 | `GET /health` (liveness) và `GET /ready` (kiểm tra database) vẫn công khai và nằm ngoài rate limit. |
| PLAT-4 | Rate limit chung trên `/api` giữ ở mức `RATE_LIMIT_MAX` mỗi phút mỗi IP. |
| PLAT-5 | Mọi response có header `X-Request-Id`. |
| PLAT-6 | Migration tự chạy khi server khởi động (hành vi hiện có). |

---

## 7. Đặc tả API

Đường dẫn gốc `/api`. Vào và ra đều là JSON, `Content-Type: application/json`. Mọi endpoint trừ đăng ký, đăng nhập, health và docs đều cần `Authorization: Bearer <token>`. Tên field JSON dùng **camelCase**; cột database dùng snake_case (map ở tầng service như các module hiện có).

### 7.1 Danh sách endpoint

| Method | Path | Ai gọi được | Thành công | Ghi chú |
| --- | --- | --- | --- | --- |
| POST | `/auth/register` | anonymous | 201 | AUTH-1 |
| POST | `/auth/login` | anonymous | 200 | AUTH-2 |
| GET | `/auth/me` | user | 200 | AUTH-3 |
| PATCH | `/auth/me` | user | 200 | AUTH-4 |
| PATCH | `/auth/me/password` | user | 204 | AUTH-5 |
| GET | `/boards` | user | 200 | BOARD-2 |
| POST | `/boards` | user | 201 | BOARD-1 |
| GET | `/boards/:id` | member | 200 | BOARD-3 |
| PATCH | `/boards/:id` | owner | 200 | BOARD-4 |
| DELETE | `/boards/:id` | owner | 204 | BOARD-5 |
| GET | `/boards/:id/members` | member | 200 | MEMBER-1 |
| POST | `/boards/:id/members` | owner | 201 | MEMBER-2 |
| DELETE | `/boards/:id/members/:userId` | owner hoặc chính người đó | 204 | MEMBER-3 |
| POST | `/boards/:id/lists` | member | 201 | LIST-1 |
| PATCH | `/lists/:id` | member | 200 | LIST-2 |
| POST | `/lists/:id/move` | member | 200 | LIST-3 |
| DELETE | `/lists/:id` | member | 204 | LIST-4 |
| POST | `/lists/:id/cards` | member | 201 | CARD-1 |
| GET | `/boards/:id/cards` | member | 200 | CARD-6 |
| GET | `/cards/:id` | member | 200 | CARD-2 |
| PATCH | `/cards/:id` | member | 200 | CARD-3 |
| POST | `/cards/:id/move` | member | 200 | CARD-4 |
| DELETE | `/cards/:id` | member | 204 | CARD-5 |
| GET | `/boards/:id/labels` | member | 200 | LABEL-1 |
| POST | `/boards/:id/labels` | member | 201 | LABEL-2 |
| PATCH | `/labels/:id` | member | 200 | LABEL-3 |
| DELETE | `/labels/:id` | member | 204 | LABEL-4 |
| PUT | `/cards/:id/labels/:labelId` | member | 204 | LABEL-5 |
| DELETE | `/cards/:id/labels/:labelId` | member | 204 | LABEL-6 |
| PUT | `/cards/:id/assignees/:userId` | member | 204 | ASSIGN-1 |
| DELETE | `/cards/:id/assignees/:userId` | member | 204 | ASSIGN-2 |
| POST | `/cards/:id/checklist-items` | member | 201 | CHECK-1 |
| PATCH | `/checklist-items/:itemId` | member | 200 | CHECK-2 |
| DELETE | `/checklist-items/:itemId` | member | 204 | CHECK-3 |

"member" nghĩa là thành viên của board chứa resource đó (owner cũng tính). Không phải thành viên → 404.

### 7.2 Dạng dữ liệu

**User**

```json
{ "id": "uuid", "email": "a@b.com", "name": "An", "createdAt": "2026-11-05T08:00:00.000Z" }
```

**Board trong danh sách** (`GET /boards`)

```json
{ "id": "uuid", "title": "Sprint 12", "description": "", "role": "owner", "memberCount": 4, "createdAt": "...", "updatedAt": "..." }
```

**Board đầy đủ** (`GET /boards/:id`)

```json
{
  "id": "uuid",
  "title": "Sprint 12",
  "description": "Team backend",
  "role": "member",
  "members": [
    { "userId": "uuid", "name": "An", "email": "an@x.com", "role": "owner" },
    { "userId": "uuid", "name": "Binh", "email": "binh@x.com", "role": "member" }
  ],
  "labels": [{ "id": "uuid", "name": "bug", "color": "#B3372E" }],
  "lists": [
    {
      "id": "uuid",
      "title": "To Do",
      "position": 1024,
      "cards": [
        {
          "id": "uuid",
          "title": "Fix login bug",
          "position": 1024,
          "dueDate": "2026-11-10",
          "dueComplete": false,
          "isOverdue": false,
          "labelIds": ["uuid"],
          "assigneeIds": ["uuid"],
          "progress": { "done": 1, "total": 3, "percent": 33 }
        }
      ]
    }
  ],
  "createdAt": "...",
  "updatedAt": "..."
}
```

`role` là vai trò của **người đang gọi**. Card trong board chỉ có dạng tóm tắt (không có `description` và `checklistItems`); label và người được giao tham chiếu bằng ID, tra cứu ở `labels[]` và `members[]` của cùng response.

**Card đầy đủ** (`GET /cards/:id`)

```json
{
  "id": "uuid",
  "boardId": "uuid",
  "listId": "uuid",
  "title": "Fix login bug",
  "description": "Users get 500 after token expires",
  "position": 1024,
  "dueDate": "2026-11-10",
  "dueComplete": false,
  "isOverdue": false,
  "labels": [{ "id": "uuid", "name": "bug", "color": "#B3372E" }],
  "assignees": [{ "id": "uuid", "name": "Binh", "email": "binh@x.com" }],
  "checklistItems": [{ "id": "uuid", "title": "Reproduce", "isDone": true, "createdAt": "..." }],
  "progress": { "done": 1, "total": 3, "percent": 33 },
  "createdAt": "...",
  "updatedAt": "..."
}
```

**Request tạo board / list / card / label / checklist** (title là bắt buộc, các field còn lại tuỳ chọn; giới hạn độ dài ở bảng 3.3)

```json
{ "title": "Sprint 12", "description": "Team backend" }
```

```json
{ "title": "Fix login bug", "description": "Users get 500", "dueDate": "2026-11-10" }
```

**Request di chuyển**

```json
{ "listId": "uuid", "beforeCardId": "uuid" }
```

`beforeCardId` bỏ trống hoặc `null` nghĩa là thả xuống cuối list.

### 7.3 Query parameter của `GET /api/boards/:id/cards`

| Tham số | Kiểu | Mặc định | Ý nghĩa |
| --- | --- | --- | --- |
| `assigneeId` | UUID hoặc `me` | không | card được giao cho người đó. `me` là người đang gọi. `none` không hỗ trợ ở v1. |
| `labelId` | danh sách UUID, ngăn bằng dấu phẩy | không | card có ít nhất một trong các label. ID không thuộc board thì chỉ không khớp gì (không lỗi). |
| `due` | `overdue` \| `today` \| `upcoming` \| `none` | tất cả | `overdue` theo BR-10; `today` = đến hạn hôm nay và `dueComplete=false`; `upcoming` = hạn sau hôm nay và `dueComplete=false`; `none` = không có hạn chót |
| `q` | chuỗi 1–100 ký tự | không | tìm chuỗi con trong `title`, không phân biệt hoa thường. Ký tự `%`, `_`, `\` được escape (như phần tìm kiếm của courses hiện có). |

Các bộ lọc kết hợp bằng **AND**; nhiều giá trị trong cùng một bộ lọc (`labelId`) kết hợp bằng **OR**. Kết quả sắp theo list (`position` của list) rồi `position` của card, nên giống thứ tự trên board. Không phân trang (board có tối đa 20 × 200 card). Giá trị lọc không hợp lệ trả 422.

### 7.4 Ví dụ

`POST /api/cards/{id}/move` với `{ "listId": "<Done>", "beforeCardId": null }` chuyển card xuống cuối cột Done.

`PATCH /api/cards/{id}` với `{ "dueComplete": true }` đánh dấu đã xong hạn. Với `{ "dueDate": null }` xoá hạn chót (và `dueComplete` về `false`).

`GET /api/boards/{id}/cards?assigneeId=me&due=overdue` trả các card quá hạn được giao cho tôi trong board này.

`POST /api/boards/{id}/members` với `{ "email": "binh@x.com" }` thêm Binh vào board (Binh phải có tài khoản).

---

## 8. Lỗi

Khuôn (không đổi): `{ "error": { "code": "...", "message": "...", "details": ... } }`

| HTTP | `code` | Khi nào |
| --- | --- | --- |
| 400 | `BAD_REQUEST` | Body JSON hỏng |
| 401 | `UNAUTHORIZED` | Thiếu, sai hoặc hết hạn token; sai thông tin đăng nhập; sai mật khẩu hiện tại |
| 403 | `FORBIDDEN` | Là thành viên nhưng làm việc chỉ owner được làm; owner cố rời board |
| 404 | `NOT_FOUND` | Route không có; resource không tồn tại **hoặc nằm trong board mà user không phải thành viên**; email thêm thành viên chưa có tài khoản; list/label không thuộc board của card |
| 409 | `CONFLICT` | Trùng email khi đăng ký, đã là thành viên, trùng tên label trong board |
| 409 | `LIMIT_EXCEEDED` | Vượt giới hạn ở BR-9 (thêm `LimitExceededError` vào `src/errors.ts`) |
| 422 | `VALIDATION_ERROR` | Body, query hoặc path không hợp lệ; giao card cho người không phải thành viên board. `details` là `[{ path, message }]` |
| 429 | (rate limit) | Gọi quá nhiều |
| 500 | `INTERNAL_ERROR` | Lỗi không lường trước; ẩn nội dung ở production |

Thêm `ForbiddenError` đã có sẵn trong `src/errors.ts`. Lưu ý đánh đổi ở v1: thêm thành viên bằng email cho biết một email có tài khoản hay không (qua 404 hay 201). Chấp nhận được vì chỉ người đã đăng nhập mới gọi được.

---

## 9. Yêu cầu phi chức năng

| ID | Yêu cầu |
| --- | --- |
| NFR-1 | **Bảo mật.** SQL luôn tham số hoá. Mật khẩu băm bằng scrypt. Helmet, CORS và giới hạn kích thước body giữ nguyên. Production từ chối `CORS_ORIGIN=*` và JWT secret mẫu. |
| NFR-2 | **Cô lập dữ liệu.** Không câu truy vấn nào đọc hoặc ghi dữ liệu board mà chưa kiểm tra user là thành viên. Không được lấy card/list/label chỉ bằng ID rồi trả về. |
| NFR-3 | **Hiệu năng.** `GET /boards/:id` với 20 list × 200 card trả về dưới 300 ms, dùng **số truy vấn cố định** (mục 5.5), không N+1. Kéo thả card chỉ ghi **một dòng** (trừ khi phải đánh số lại list). |
| NFR-4 | **Nhất quán.** Thao tác ghi nhiều dòng chạy trong một transaction: tạo board, xoá thành viên (kèm bỏ giao), đánh số lại position. |
| NFR-5 | **Quan sát.** Log request có request ID; field nhạy cảm được redact (hiện có). |
| NFR-6 | **Cổng chất lượng.** `pnpm check`, `pnpm typecheck`, `pnpm test`, `pnpm build` đều pass. |
| NFR-7 | **Tài liệu.** OpenAPI đầy đủ và `docs/MANUAL-SETUP.md` được cập nhật cho mỗi file mới. |

---

## 10. Tiêu chí nghiệm thu

Viết theo dạng Given / When / Then (Cho trước / Khi / Thì). Mỗi mục NÊN thành một test tự động. Mục đánh dấu **(DB)** cần PostgreSQL thật (service container trong CI).

### Tài khoản

1. Khi đăng ký với dữ liệu hợp lệ, thì trả 201, response có `token` và không có `password_hash`. **(DB)**
2. Khi đăng ký bằng email đã tồn tại nhưng khác hoa thường, thì trả 409. **(DB)**
3. Khi đăng nhập sai mật khẩu, thì trả 401 với thông báo giống hệt khi email không tồn tại. **(DB)**
4. Khi gọi `PATCH /auth/me/password` với `currentPassword` sai, thì trả 401 và mật khẩu không đổi. **(DB)**
5. Khi gọi bất kỳ endpoint `/boards`, `/lists`, `/cards`, `/labels` mà không có token, thì trả 401.

### Board và thành viên

6. Khi tạo board, thì người tạo là `owner`, board có đúng 3 list "To Do", "Doing", "Done" theo thứ tự đó. **(DB)**
7. Cho trước board của An, khi Binh (chưa là thành viên) gọi `GET /boards/:id`, thì trả 404. **(DB)**
8. Khi owner thêm Binh bằng email, thì Binh thấy board trong `GET /boards` với `role: "member"`. **(DB)**
9. Khi owner thêm email chưa đăng ký, thì trả 404; khi thêm người đã là thành viên, thì trả 409. **(DB)**
10. Khi member (không phải owner) gọi `PATCH /boards/:id`, `DELETE /boards/:id` hoặc thêm thành viên, thì trả 403. **(DB)**
11. Khi owner cố rời board, thì trả 403. **(DB)**
12. Khi member tự rời board, thì không còn thấy board (404) và mọi card từng giao cho họ trong board đó không còn assignee là họ, nhưng card vẫn tồn tại. **(DB)**
13. Khi xoá board, thì list, card, label, checklist của nó đều biến mất. **(DB)**

### List và card

14. Khi tạo list mới, thì nó nằm cuối board; khi tạo card mới, thì nó nằm cuối list. **(DB)**
15. Khi `POST /lists/:id/move` với `beforeListId`, thì thứ tự list trong `GET /boards/:id` đổi đúng. **(DB)**
16. Khi kéo card A vào giữa B và C cùng list, thì thứ tự là B, A, C và chỉ card A bị đổi `position`. **(DB)**
17. Khi kéo card sang list khác cùng board, thì `listId` đổi và card nằm đúng chỗ. **(DB)**
18. Khi kéo card sang list của board khác, thì trả 404 và card không đổi. **(DB)**
19. Khi chèn liên tiếp nhiều lần vào cùng một khe làm khoảng cách nhỏ hơn 0.001, thì server đánh số lại list và thứ tự vẫn đúng. **(DB)**
20. Khi xoá list có 5 card, thì 5 card đó biến mất; khi xoá card, thì checklist và liên kết label/assignee của nó cũng biến mất. **(DB)**
21. Cho trước card có `dueDate` hôm qua và `dueComplete=false`, thì `isOverdue` là true; sau khi đặt `dueComplete=true`, thì `isOverdue` là false. **(DB)**
22. Khi `PATCH` với body rỗng, thì trả 422.
23. Khi thêm card thứ 201 vào một list, thì trả 409 `LIMIT_EXCEEDED`. **(DB)**

### Label, người được giao, checklist, lọc

24. Khi tạo label "Bug" rồi "bug" trong cùng board, thì lần hai trả 409; ở board khác thì được. **(DB)**
25. Khi gắn label của board khác vào card, thì trả 404. **(DB)**
26. Khi gắn cùng label hai lần, thì cả hai lần trả 204 và card chỉ có label đó một lần. **(DB)**
27. Khi xoá label đang dùng ở 3 card, thì 3 card vẫn còn và không còn label đó. **(DB)**
28. Khi giao card cho người không phải thành viên board, thì trả 422. **(DB)**
29. Khi card có 3 việc con và 1 cái done, thì `progress` là `{done:1,total:3,percent:33}`; khi tick hết, thì card không tự đổi `dueComplete` hay list. **(DB)**
30. Khi gọi `GET /boards/:id/cards?assigneeId=me&due=overdue`, thì chỉ trả card được giao cho người gọi và đang quá hạn. **(DB)**
31. Khi `GET /boards/:id` với 20 list × 200 card, thì số truy vấn SQL không đổi so với board nhỏ (không N+1). **(DB)**

### Nền tảng

32. Mọi response đều có header `X-Request-Id`.
33. `/docs` liệt kê đủ mọi endpoint ở 7.1.

---

## 11. Thứ tự build đề xuất

> Hướng dẫn build chi tiết từng bước (phần 1: tự làm, không code; phần 2: code đáp án đã chạy thật) nằm ở [README.md](README.md) (và các file `01`–`04`).

Các bước nhỏ; mỗi bước kết thúc khi cổng chất lượng (NFR-6) xanh.

1. **Migration + lỗi.** `002_task_board.sql`, `LimitExceededError`.
2. **Bổ sung auth.** `PATCH /auth/me`, `PATCH /auth/me/password`.
3. **Boards + thành viên.** Tạo board (transaction, 3 list mặc định), danh sách, sửa, xoá, thêm/xoá thành viên, hàm dùng chung `requireBoardMember`. Test quyền owner/member/non-member thật kỹ ở bước này vì mọi bước sau dựa vào nó.
4. **Lists.** Tạo, đổi tên, xoá; tiện ích tính `position` ở cuối.
5. **Cards cơ bản.** Tạo, xem, sửa, xoá, `dueDate`/`dueComplete`/`isOverdue`.
6. **Kéo thả.** `POST /cards/:id/move`, `POST /lists/:id/move`, thuật toán position và đánh số lại (mục 5.4). Có test riêng cho thuật toán.
7. **Xem cả board.** `GET /boards/:id` với số truy vấn cố định (mục 5.5).
8. **Labels và assignees.** CRUD label, gắn/gỡ, giao/bỏ giao, bỏ assignee khi thành viên rời.
9. **Checklist** và `progress`.
10. **Lọc card** `GET /boards/:id/cards`.
11. **Test tích hợp** với PostgreSQL thật trong CI (các tiêu chí đánh dấu **(DB)**).
12. **OpenAPI và tài liệu.** Cập nhật `src/docs/openapi.ts`, `README.md`, `docs/MANUAL-SETUP.md`.

Cấu trúc file đề xuất, theo quy ước hiện có (module nhỏ, mỗi module 4 tầng):

```
src/modules/boards/     boards.schema.ts  boards.repository.ts  boards.service.ts  boards.routes.ts   (gồm members)
src/modules/lists/      lists.schema.ts   lists.repository.ts   lists.service.ts   lists.routes.ts
src/modules/cards/      cards.schema.ts   cards.repository.ts   cards.service.ts   cards.routes.ts    (gồm assignees, checklist)
src/modules/labels/     labels.schema.ts  labels.repository.ts  labels.service.ts  labels.routes.ts
src/lib/position.ts     tính position khi chèn / đánh số lại (hàm thuần, dễ test)
migrations/002_task_board.sql
tests/                  boards.test.ts  lists.test.ts  cards.test.ts  labels.test.ts  position.test.ts
```

Mount router theo kiểu phẳng: `/api/boards`, `/api/lists`, `/api/cards`, `/api/labels`, `/api/checklist-items`. Route lồng như `/boards/:id/lists` khai báo trong router của module sở hữu hành động đó.

---

## 12. Các quyết định còn mở (đã chọn mặc định, chỉ đổi khi cần)

| Chủ đề | Mặc định ở v1 | Có thể làm sau |
| --- | --- | --- |
| Mời thành viên | Thêm ngay bằng email, người đó phải có tài khoản | link mời, lời mời chờ chấp nhận, email |
| Vai trò | `owner` và `member` | `admin`, `viewer` (chỉ xem) |
| Chuyển quyền owner | Không | endpoint đổi owner |
| Xoá | Xoá cứng | archive card/list/board, thùng rác |
| Hoạt động | Không ghi lại | bảng `activity` + comment |
| Múi giờ | Chỉ UTC | cài đặt múi giờ riêng |
| Đồng thời | Người ghi sau thắng | `version` / `If-Match` để phát hiện xung đột |
| Realtime | Client tải lại | WebSocket hoặc SSE |
| Nhiều checklist / card | Một checklist | nhiều checklist có tên |
