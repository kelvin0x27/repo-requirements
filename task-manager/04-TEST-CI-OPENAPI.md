# Task Board 4/4 — Test tích hợp, CI, OpenAPI và tài liệu

[← 03: Labels, checklist, lọc](03-LABELS-CHECKLIST-FILTER.md) · **04** · [README](README.md)

File cuối: chứng minh mọi tiêu chí nghiệm thu có test chạy trên PostgreSQL thật (cả ở CI), rồi mô tả toàn bộ route trong OpenAPI và đồng bộ tài liệu. Cần làm xong [03](03-LABELS-CHECKLIST-FILTER.md) trước. Xong file này thì đọc lại [Phụ lục A](README.md#phu-luc-a) ở README.

| Bước | Nội dung | Hướng dẫn | Đáp án |
| --- | --- | --- | --- |
| 11 | Test tích hợp với PostgreSQL thật và CI | [P1](#p1-b11) | [P2](#p2-b11) |
| 12 | OpenAPI và tài liệu | [P1](#p1-b12) | [P2](#p2-b12) |
| | Lỗi hay gặp | [Xem](#loi-hay-gap) | |

---

# PHẦN 1. HƯỚNG DẪN TỰ LÀM (không code)

Mỗi bước gồm: **Mục tiêu** → **Làm theo thứ tự** → **Khái niệm** → **Kỹ thuật/thuật toán** (hộp riêng) → **Cạm bẫy** → **Tự kiểm tra** (checklist review).

---

<a id="p1-b11"></a>

## Bước 11. Test tích hợp với PostgreSQL thật và CI

**Mục tiêu.** Mọi tiêu chí nghiệm thu đánh dấu **(DB)** (mục 10 requirement) đều có test tự động, và CI chạy được chúng.

**Làm theo thứ tự**

1. Đối chiếu 33 tiêu chí mục 10 với các file test đã viết (bảng dưới); chỗ nào thiếu thì bổ sung.
2. Thêm `tests/unauthenticated.test.ts` (1 test): gọi không kèm token 10 endpoint đại diện (`GET`/`POST /boards`, `GET /boards/:id`, `POST /boards/:id/lists`, `PATCH /lists/:id`, `GET /cards/:id`, `POST /cards/:id/move`, `GET /boards/:id/labels`, `PATCH /labels/:id`, `PATCH /checklist-items/:itemId`, với một UUID bất kỳ), tất cả phải 401 (tiêu chí 5).
3. Sửa `.github/workflows/ci.yml`: thêm **service container** `postgres` (image `postgres:17-alpine`, user/mật khẩu `app`, DB `app_test`, mở cổng 5432, có health-check `pg_isready`) cho job `check`, ngay dưới `runs-on`, để `pnpm test` có DB.

**Khái niệm cần nắm**

- **Test tích hợp** chạy cả chuỗi routes → service → repository → DB thật, bắt được lỗi SQL, ràng buộc, transaction mà test mock không thấy.
- **Service container** của GitHub Actions: GitHub bật một container Postgres cạnh job, mở cổng 5432. `vitest.config.mts` trỏ sẵn tới `localhost:5432/app_test` nên chỉ cần tạo đúng user/mật khẩu/tên DB.

**Ánh xạ tiêu chí nghiệm thu → file test**

| Tiêu chí (mục 10) | File test |
| --- | --- |
| 1-4 Tài khoản | `auth.test.ts` |
| 5 Không có token | `unauthenticated.test.ts` |
| 6-13 Board, thành viên | `boards.test.ts`, `assignees.test.ts` (12), `cascade.test.ts` (13) |
| 14-15, 20 List, xoá dây chuyền | `lists.test.ts`, `cards.test.ts` (14, 20), `board-view.test.ts` (15: thứ tự đọc qua `GET /boards/:id`), `move.test.ts`, `cascade.test.ts` (20) |
| 16-19 Kéo thả | `move.test.ts`, `position.test.ts` |
| 21-23 Card | `cards.test.ts` |
| 24-28 Label, assignee | `labels.test.ts`, `assignees.test.ts` |
| 29 Checklist | `checklist.test.ts` |
| 30 Lọc | `card-filter.test.ts` |
| 31 Không N+1 | `board-view.test.ts` |
| 32-33 Nền tảng | `app.test.ts` ([bước 12](#p1-b12)) |

**Cạm bẫy**

- Tên DB, user, mật khẩu của service container phải khớp `DATABASE_URL` trong `vitest.config.mts`.
- Thêm `options` health-check cho container để job không chạy test khi Postgres chưa sẵn sàng.

**Tự kiểm tra (review)**

- [ ] Xoá DB test rồi chạy lại `pnpm test` từ đầu vẫn xanh (test tự migrate).
- [ ] Chạy test hai lần liên tiếp vẫn xanh (không phụ thuộc dữ liệu lần trước).
- [ ] CI xanh trên nhánh (push lên GitHub để xem).
- [ ] `pnpm test`: 72 test.

---

<a id="p1-b12"></a>

## Bước 12. OpenAPI và tài liệu

**Mục tiêu.** Mọi route có trong `/docs`; tài liệu trong repo khớp code.

**Làm theo thứ tự**

1. `src/docs/openapi.ts`:
   - Import các schema body: `changePasswordSchema`, `updateMeSchema` (auth); `createBoardSchema`, `updateBoardSchema`, `addMemberSchema`; `createListSchema`, `updateListSchema`, `moveListSchema`; `createCardSchema`, `updateCardSchema`, `moveCardSchema`, `createChecklistItemSchema`, `updateChecklistItemSchema`; `createLabelSchema`, `updateLabelSchema`.
   - Sau `errorRef`, thêm: bảng `errorText` (mô tả cho 401/403/404/409/422), `pathParam(name)` (tham số đường dẫn UUID), `queryParam(name, description)`, kiểu `OpOptions` (`ok`, `params`, `query`, `body`, `errors`), hàm `op(tag, summary, options)` và object `taskBoardPaths` (mỗi route một lệnh gọi `op`, kể cả `PATCH /api/auth/me/password`).
   - `op` dựng: `tags: [tag]`, `summary`, `security` (dùng `secured` có sẵn), `parameters` (mỗi tên trong `params` qua `pathParam`, rồi đến các phần tử `query`), `requestBody` chỉ khi có `body`, `responses` gồm mã `ok` (mô tả "Success") cộng 401 và mọi mã trong `errors` (mô tả tra `errorText`, nội dung là `errorRef`).
   - `errors` của từng route (ngoài 401 luôn có): **404** cho mọi route có tham số đường dẫn; **403** cho bốn route chỉ owner hoặc liên quan quyền owner (`PATCH`/`DELETE /api/boards/{id}`, `POST /api/boards/{id}/members`, `DELETE /api/boards/{id}/members/{userId}`); **409** cho route có thể vượt giới hạn hoặc trùng (`POST /api/boards`, `POST .../members`, `POST .../lists`, `POST .../cards`, `PUT .../labels/{labelId}`, `PUT .../assignees/{userId}`, `POST .../checklist-items`, `POST /api/boards/{id}/labels`, `PATCH /api/labels/{id}`); **422** cho route có `body` hoặc `query`, cộng `PUT .../assignees/{userId}` (giao cho người ngoài board). `GET /api/boards` không có lỗi nào thêm.
   - `GET /api/boards/{id}/cards` có 4 `queryParam`: `assigneeId`, `labelId`, `due`, `q`.
   - Trong `openapiSpec`: `tags` thành `Auth`, `Boards`, `Lists`, `Cards`, `Labels`, `Courses`, `Health` (bốn tag mới chen giữa `Auth` và `Courses`); trải `taskBoardPaths` vào đầu `paths`; thêm `patch` (trước `get` có sẵn) cho `/api/auth/me` bằng `op` với `ok: 200`, `body: updateMeSchema`, `errors: [422]`. Phần còn lại của `openapiSpec` giữ nguyên.
   - Request body **sinh từ chính schema Zod** (hàm `json(schema)` có sẵn), nên không lệch với code.
2. `tests/app.test.ts`: import `openapiSpec`; thêm khối `describe("openapi")` sau khối `describe("app")`: danh sách 34 endpoint ở 7.1 (dạng `METHOD /path`, tham số viết `{id}`), mỗi endpoint một test (`it.each`) khẳng định `openapiSpec.paths[path][method]` tồn tại (tiêu chí 33).
3. **Đồng bộ tài liệu (CLAUDE.md bắt buộc; Phần 2 không có đáp án cho việc này):** các file bạn đã sửa mà `docs/MANUAL-SETUP.md` có trích code block cần được cập nhật cùng lúc. Với bài này gồm: `src/errors.ts`, `src/db/pool.ts`, `src/config/env.ts`, `.env.example` (bảng biến môi trường), `src/modules/auth/*` (4 file), `src/app.ts`, `src/docs/openapi.ts`, `vitest.config.mts`, `tests/app.test.ts`, `.github/workflows/ci.yml`. Với module mới, thêm phần mô tả vào MANUAL-SETUP hoặc ghi rõ ở README rằng chúng nằm ngoài hướng dẫn dựng-từ-đầu.
4. Cập nhật `README.md` của repo (các endpoint mới, cách chạy test với `app_test`); cũng không có đáp án ở Phần 2.
5. Chạy đủ 4 lệnh: `pnpm check`, `pnpm typecheck`, `pnpm test`, `pnpm build`.

> **Kỹ thuật: mô tả route bằng một hàm nhỏ**
> Hơn 30 route với cùng khuôn (tag, bảo mật, tham số đường dẫn, query, body, danh sách lỗi) mà viết tay từng cái sẽ rất dài và dễ sai. Hàm trợ giúp `op(tag, summary, { ok, params, query, body, errors })` dựng đúng khuôn OpenAPI: luôn có `security`, luôn có response 401 cộng các mã trong `errors`, chỉ thêm `requestBody` khi có `body`. Mỗi route còn lại **một lệnh gọi**. Hàm `json` có sẵn dựa trên `io: "input"` của `z.toJSONSchema` nên tài liệu mô tả đúng cái client **gửi** (trước khi áp default).

**Tự kiểm tra (review)**

- [ ] Mở `http://localhost:3000/docs`, thử gọi vài route bằng nút *Authorize* với token.
- [ ] Mỗi route mới có test; mỗi file module có đủ 4 tầng, không SQL ngoài repository.
- [ ] Không có `req.user!`, không có `../` trong import (dùng `@/...`).
- [ ] Mọi biến môi trường mới có ở cả `env.ts` và `.env.example`.
- [ ] `pnpm test`: 106 test (thêm 34 test endpoint); `pnpm build` thành công.

---

<a id="loi-hay-gap"></a>

# LỖI HAY GẶP (BƯỚC 11–12)

| Triệu chứng | Nguyên nhân thường gặp |
| --- | --- |
| Lỗi import `@/...` khi build | Quên `tsc-alias` (đã có trong `pnpm build`); chạy `pnpm build`, đừng chạy `tsc` trần. |

---

# PHẦN 2. CODE ĐÁP ÁN (copy chạy được)

Mở phần này **sau khi** bạn tự làm xong bước tương ứng ở Phần 1. Cách đọc (tạo file, thay đoạn, thêm sau đoạn): xem [README → Cách đọc Phần 2](README.md#cach-doc-phan-2).

---

<a id="p2-b11"></a>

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

<a id="p2-b12"></a>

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

Thêm ngay **sau** đoạn bắt đầu bằng `const errorRef = {`:

```ts
// ---- Task board: mỗi route mô tả bằng một dòng `op(...)` để file không phình ra ----
const errorText: Record<number, string> = {
  401: "Unauthorized",
  403: "Forbidden (member trying an owner-only action)",
  404: "Not found (or not a member of the board)",
  409: "Conflict or LIMIT_EXCEEDED",
  422: "Validation error",
};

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
```

**Thay** đoạn bắt đầu bằng `export const openapiSpec = {` bằng:

```ts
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

**Thử bằng tay (tuỳ chọn):** `pnpm dev`, mở `http://localhost:3000/docs`, hoặc chạy đoạn curl ở [README → Thử nhanh](README.md#thu-nhanh).

---

[← 03: Labels, checklist, lọc](03-LABELS-CHECKLIST-FILTER.md) · [README](README.md)
