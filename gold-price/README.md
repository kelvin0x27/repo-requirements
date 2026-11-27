# Gold Price API — Hướng dẫn build từng bước

Server trả giá vàng (thế giới + Việt Nam) cho web. Lấy từ nhiều nguồn, nguồn này sập thì tự chuyển nguồn khác, cache 1 tiếng, tự cập nhật mỗi giờ, lưu lịch sử vào Postgres.

Stack giống `mini-app-server`: TypeScript + Express 5 + Zod + Vitest + Biome + pnpm. Code đáp án (Phần 2) **đã chạy thật**: mỗi bước đều qua `pnpm check`, `pnpm typecheck`, `pnpm test`, và đã gọi thử nguồn thật ngày 23/11/2026. Phần [Deploy](#deploy) (bước 8) đã build image Docker, chạy stack prod (app + Postgres) và lint workflow bằng `actionlint`.

Phiên bản đã thử: Node 22.14, pnpm 12.16, TypeScript 7.0, Vitest 5.1, Docker Compose v5.

## Các file

| File | Phase | Bước | Nội dung |
| --- | --- | --- | --- |
| [01-SETUP-NGUON-GIA-THE-GIOI.md](01-SETUP-NGUON-GIA-THE-GIOI.md) | 1 | 0–3 | Setup project, khung server, `BaseSource` + nguồn gold-api.com, xoay nguồn (fallback) với Yahoo, vang.today |
| [02-GIA-VN-CACHE-TU-DONG.md](02-GIA-VN-CACHE-TU-DONG.md) | 2 | 4–6 | Giá vàng VN (vang.today, PNJ), cache 1 tiếng + chống gọi trùng + giá cũ khi nguồn sập, tự động cập nhật mỗi giờ |
| [03-LICH-SU-POSTGRES.md](03-LICH-SU-POSTGRES.md) | 3 | 7 | Lưu lịch sử giá vào Postgres, API lịch sử. Cách thêm nguồn mới. Mở rộng sau |
| [README.md → Deploy](#deploy) | | 8 | Docker, GitHub Actions (CI + deploy), chuẩn bị VPS, vận hành |

**Làm theo thứ tự.** Đơn giản trước, phức tạp sau: bước 1–4 chưa có cache, chưa có DB, bước 8 mới đụng tới server thật.

Mỗi file chia 2 phần:

- **Phần 1: Hướng dẫn tự làm.** Mô tả từng file, từng hàm (nhận gì, trả gì, lỗi khi nào, làm thế nào), kèm cạm bẫy và test cần viết. Phần này không có code đáp án.
- **Phần 2: Code đáp án.** Code đầy đủ của từng bước.

## Cách dùng

1. Đọc Phần 1 của bước N → tự code + tự viết test.
2. Chạy `pnpm check && pnpm typecheck && pnpm test`. Đỏ thì sửa.
3. Mở Phần 2 bước N so sánh → commit → sang bước N+1.

## Kết quả cuối cùng

| Endpoint | Trả về |
| --- | --- |
| `GET /health` | `{ status: "ok", uptime }` |
| `GET /api/prices/world` | Giá XAU/USD hiện tại |
| `GET /api/prices/vn` | Giá vàng miếng SJC + nhẫn 9999 (VND/lượng) |
| `GET /api/prices/:market/history?days=7&code=SJC_BAR` | Lịch sử giá, cũ → mới |

```json
// GET /api/prices/vn
{
  "market": "vn",
  "source": "vang.today",
  "fetchedAt": "2026-11-23T03:19:38.768Z",
  "stale": false,
  "quotes": [
    { "code": "SJC_BAR", "name": "Vàng miếng SJC", "buy": 130000000, "sell": 135000000, "unit": "VND/luong" },
    { "code": "RING_9999", "name": "Nhẫn trơn 9999", "buy": 128800000, "sell": 134800000, "unit": "VND/luong" }
  ]
}
```

## Kiến trúc

```mermaid
flowchart LR
    W[Web] -->|GET /api/prices/vn| R[prices.routes]
    R --> S[PriceService]
    T[Scheduler mỗi 1h] -->|refresh| S
    S -->|còn hạn| C[(Cache RAM)]
    S -->|hết hạn| F[fetchFirstOk]
    F -->|1. thử| A[VangTodayVnSource]
    F -->|2. sập thì thử| B[PnjSource]
    S -->|có giá mới| H[(Postgres price_history)]
```

- **Source**: mỗi nguồn là 1 class kế thừa `BaseSource`, chỉ lo "gọi API + đổi về dạng chuẩn".
- **fetchFirstOk**: thử nguồn theo thứ tự ưu tiên, trả nguồn đầu tiên thành công.
- **PriceService**: cache + chống gọi trùng + trả giá cũ khi mọi nguồn sập.
- **Scheduler**: mỗi giờ gọi `refresh` → cache luôn nóng, nguồn bị gọi ~1 lần/giờ.

Cây thư mục cuối cùng:

```
src/
  app.ts, server.ts, errors.ts
  config/env.ts, logger.ts
  db/pool.ts, migrate.ts
  lib/http.ts
  middleware/error-handler.ts
  modules/health/health.routes.ts
  modules/prices/
    prices.types.ts      # Quote, PriceSource, Market
    prices.service.ts    # cache + fallback
    prices.routes.ts
    fallback.ts
    price-scheduler.ts
    history.repo.ts
    sources/
      base-source.ts     # ★ core chung
      index.ts           # ★ danh sách nguồn (thêm nguồn = thêm 1 dòng)
      gold-api.source.ts, yahoo.source.ts, vang-today.source.ts, pnj.source.ts
migrations/001_price_history.sql
tests/*.test.ts
.github/workflows/ci.yml, deploy.yml   # bước 8
Dockerfile, .dockerignore, docker-compose.prod.yml, Caddyfile   # bước 8
```

## Nguồn giá (đã kiểm tra 23/11/2026)

| Nguồn | Market | URL | Đơn vị gốc | Ghi chú |
| --- | --- | --- | --- | --- |
| gold-api.com | world | `https://api.gold-api.com/price/XAU` | USD/oz | Free, không cần key |
| Yahoo | world | `https://query1.finance.yahoo.com/v8/finance/chart/GC=F` | USD/oz | **Bắt buộc có User-Agent**, không thì 429 |
| vang.today | world + vn | `https://www.vang.today/api/prices` | USD/oz, VND/lượng | 1 API có cả 2 market |
| PNJ | vn | `https://edge-api.pnj.io/ecom-frontend/v1/get-gold-price?zone=00` | **nghìn đồng/chỉ** | Phải đổi đơn vị |
| ~~SJC~~ | | sjc.com.vn | | Cloudflare chặn |
| ~~DOJI, BTMC~~ | | | | API chết |

Nguồn free có thể chết bất cứ lúc nào, đó chính là lý do phải xoay nguồn.

<a id="deploy"></a>

## Deploy (bước 8): GitHub Actions + VPS

**Làm sau bước nào?** Nên deploy khi đã xong [bước 7](03-LICH-SU-POSTGRES.md#p1-b7): stack prod (app + Postgres) được kiểm tra ở trạng thái này. Deploy sớm hơn (từ bước 1) cũng được, nhưng cần biết:

- `Dockerfile` có `COPY migrations ./migrations`. Trước bước 7 thư mục `migrations/` còn rỗng, mà git không lưu thư mục rỗng → build image trên GitHub báo lỗi `"/migrations": not found`. Commit thêm 1 file rỗng `migrations/.gitkeep` là đủ (`migrate()` ở bước 7 chỉ đọc file `.sql`).
- `.env` trên VPS vẫn phải điền đủ `POSTGRES_*`: `docker-compose.prod.yml` luôn chạy service `db`, và `app` chỉ khởi động khi `db` đã khoẻ. Trước bước 7 app không dùng tới DB, chỉ là phải có.
- Không cần xoá biến của bước chưa làm (`SOURCE_TIMEOUT_MS` trước bước 2, `CACHE_TTL_MINUTES` trước bước 5, `DATABASE_URL` mà compose tự đặt trước bước 7): `env.ts` dùng `z.object` nên biến không khai báo bị bỏ qua.
- `curl .../api/prices/vn` ở bước kiểm tra cuối chỉ có kết quả từ bước 4. Trước đó thử `/health` (và `/api/prices/world` từ bước 2).

**Mục tiêu:**

- Mở PR → GitHub tự chạy `check`, `typecheck`, `test` (có Postgres), `build`. Đỏ thì không merge.
- Merge vào `main` → tự build image Docker → đẩy lên GHCR → SSH vào VPS → chạy bản mới → kiểm tra `/health`. Không cần SSH tay.
- Web gọi `https://<domain>/api/prices/vn`, có HTTPS tự động.

### Luồng

```mermaid
flowchart LR
    PR["Mở PR"] --> CI["ci.yml: check, typecheck, test, build"]
    M["Push / merge vào main"] --> D1["deploy.yml: job ci (gọi lại ci.yml)"]
    D1 --> D2["job build: docker build, push ghcr.io/owner/repo:SHA"]
    D2 --> D3["job deploy: SSH vào VPS"]
    D3 --> V1["sửa IMAGE_TAG=SHA trong .env"]
    V1 --> V2["docker compose pull + up -d"]
    V2 --> V3{"/health OK trong 60s?"}
    V3 -->|có| OK["✓ xong"]
    V3 -->|không| FAIL["✗ in log app, job đỏ"]
```

Trên VPS:

```
Internet ──443──→ Caddy (HTTPS tự động) ──→ app:3000 ──→ db:5432 (Postgres, không mở ra ngoài)
                                              ↑
                         127.0.0.1:3000 (chỉ để workflow kiểm tra /health)
```

**Vì sao chọn cách này:**

- **Build image trên GitHub, VPS chỉ `pull`:** VPS không cần Node, pnpm, source code. VPS yếu cũng không bị build làm treo.
- **Tag image bằng commit SHA** (không chỉ `latest`): biết chính xác bản nào đang chạy, quay lại bản cũ chỉ cần đổi tag.
- **GHCR (GitHub Container Registry):** miễn phí, đăng nhập bằng `GITHUB_TOKEN` có sẵn trong workflow, không phải tạo token riêng.
- **Migration chạy lúc app khởi động** ([bước 7](03-LICH-SU-POSTGRES.md#p1-b7) đã làm, có advisory lock) → deploy không cần bước migrate riêng.

### File cần thêm vào repo

Thứ tự viết: `package.json` (thêm `packageManager` nếu chưa có) → `Dockerfile` → `.dockerignore` → `docker-compose.prod.yml` → `Caddyfile` → `.github/workflows/ci.yml` → `.github/workflows/deploy.yml`. Sau đó làm [Chuẩn bị VPS](#chuan-bi-vps).

`Dockerfile` cài `pnpm@12.16.1`: đổi cho khớp với `packageManager` trong `package.json`.

**`Dockerfile`**: build nhiều tầng (multi-stage).

| Tầng | Làm gì | Vì sao |
| --- | --- | --- |
| `build` | Cài **mọi** dependency, `pnpm build` ra `dist/` | Build cần `typescript`, `tsc-alias` (devDependencies) |
| `prod-deps` | `pnpm install --prod` | Chỉ lấy gói cần lúc chạy |
| cuối | Chỉ copy `node_modules` (prod) + `dist/` + `migrations/` + `package.json` | Image nhỏ, không có source TS, không có công cụ build |

Cần nhớ:

- Copy `package.json`, `pnpm-lock.yaml`, **`pnpm-workspace.yaml`** trước, `pnpm install`, rồi mới copy `src`. Sửa code mà không đổi dependency thì Docker dùng lại cache tầng install → build nhanh.
- `pnpm install --frozen-lockfile`: lockfile lệch với `package.json` thì **báo lỗi** thay vì tự cài bản khác.
- `ENV NODE_ENV=production`: logger không dùng `pino-pretty` (gói này không có trong image).
- **Phải `COPY migrations`**: `migrate()` đọc `process.cwd()/migrations`, và `WORKDIR /app` nên đường dẫn là `/app/migrations`.
- `USER node`: không chạy bằng root.
- `HEALTHCHECK` gọi `/health` bằng `wget` (image alpine có sẵn, không có `curl`).
- `CMD ["node", ..., "dist/server.js"]`, **không** dùng `pnpm start`: chạy `node` trực tiếp thì `SIGTERM` của `docker stop` tới thẳng app → `shutdown()` trong `server.ts` ([bước 1](01-SETUP-NGUON-GIA-THE-GIOI.md#p1-b1), [bước 7](03-LICH-SU-POSTGRES.md#p1-b7)) chạy, tắt êm.

```dockerfile
# ---- Stage 1: build (cần devDependencies: typescript, tsc-alias) ----
FROM node:22-alpine AS build
WORKDIR /app
RUN npm install -g pnpm@12.16.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN pnpm build

# ---- Stage 2: chỉ cài dependencies cần lúc chạy ----
FROM node:22-alpine AS prod-deps
WORKDIR /app
RUN npm install -g pnpm@12.16.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod

# ---- Stage 3: image chạy thật (không pnpm, không TypeScript, không source) ----
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY migrations ./migrations
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "--enable-source-maps", "dist/server.js"]
```

**`.dockerignore`**

Bỏ `node_modules`, `dist`, `coverage`, `tests`, `.env`, `.git`, `.github`, log. Nhất là **`.env`**: không để mật khẩu lọt vào image.

```
node_modules
dist
coverage
tests
.env
.git
.github
*.log
```

**`docker-compose.prod.yml`**: file chạy trên VPS.

Khác `docker-compose.yml` (chỉ có DB cho dev) ở chỗ có đủ 3 service:

| Service | Ghi chú |
| --- | --- |
| `app` | `image: ${IMAGE}:${IMAGE_TAG:-latest}` lấy từ `.env` trên VPS (thiếu `IMAGE_TAG` thì dùng `latest`). Đọc `.env` qua `env_file`, đặt thêm `NODE_ENV: production`. `DATABASE_URL` trỏ tới host `db` (tên service), không phải `localhost`. Port chỉ mở `127.0.0.1:3000` |
| `db` | Postgres 17, có volume. **Không** khai báo `ports` → Internet không chạm được DB. `depends_on: condition: service_healthy` để app chờ DB sẵn sàng mới chạy migration |
| `caddy` | Mở cổng 80, 443. Tự xin chứng chỉ Let's Encrypt cho `DOMAIN`, chuyển request vào `app:3000` |

`docker compose` tự đọc file `.env` cùng thư mục để thay `${...}` trong file compose. `env_file: .env` thì đưa các biến đó vào container. Một file `.env` dùng cho cả hai.

```yaml
services:
  app:
    image: ${IMAGE}:${IMAGE_TAG:-latest}
    restart: unless-stopped
    env_file: .env
    environment:
      NODE_ENV: production
      DATABASE_URL: postgres://${POSTGRES_USER}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB}
    ports:
      - "127.0.0.1:3000:3000" # chỉ localhost; ra Internet đi qua Caddy
    depends_on:
      db:
        condition: service_healthy

  db:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: ${POSTGRES_DB}
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}"]
      interval: 5s
      timeout: 3s
      retries: 10

  caddy: # reverse proxy + HTTPS tự động (Let's Encrypt)
    image: caddy:2-alpine
    restart: unless-stopped
    environment:
      DOMAIN: ${DOMAIN}
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
      - caddy_config:/config
    depends_on:
      - app

volumes:
  pgdata:
  caddy_data:
  caddy_config:
```

**`Caddyfile`**

3 dòng: domain lấy từ biến `DOMAIN`, nén gzip, `reverse_proxy app:3000`.

```
{$DOMAIN} {
	encode gzip
	reverse_proxy app:3000
}
```

**`.github/workflows/ci.yml`**

- **Chạy khi:** `pull_request`, và khi được workflow khác gọi (`workflow_call`).
- **Postgres cho test:** khai báo `services.postgres` với `POSTGRES_DB: gold_test`, map cổng `5433:5432`, đúng với `DATABASE_URL` trong `vitest.config.mts`. Không phải sửa config test.
- **Các bước:** checkout → `pnpm/action-setup` (đọc version từ `packageManager`) → `setup-node` 22 có cache pnpm → `pnpm install --frozen-lockfile` → `check` → `typecheck` → `test` → `build`.

```yaml
name: CI

on:
  pull_request:
  workflow_call: # deploy.yml gọi lại workflow này trước khi build image

jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    services:
      postgres: # cho tests/history.test.ts, giống vitest.config.mts: localhost:5433/gold_test
        image: postgres:17-alpine
        env:
          POSTGRES_USER: app
          POSTGRES_PASSWORD: app
          POSTGRES_DB: gold_test
        ports:
          - 5433:5432
        options: >-
          --health-cmd "pg_isready -U app -d gold_test"
          --health-interval 5s
          --health-timeout 3s
          --health-retries 10
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4 # tự đọc version từ "packageManager" trong package.json
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm check
      - run: pnpm typecheck
      - run: pnpm test
      - run: pnpm build
```

**`.github/workflows/deploy.yml`**

- **Chạy khi:** push vào `main`, hoặc bấm tay (`workflow_dispatch`).
- **`concurrency`:** 2 lần push liền nhau thì deploy lần lượt, không chạy chồng.
- **3 job nối nhau bằng `needs`:**
  1. `ci`: `uses: ./.github/workflows/ci.yml`. Test đỏ thì dừng, không build.
  2. `build`: login GHCR bằng `GITHUB_TOKEN` (cần `permissions: packages: write`), `docker/build-push-action` đẩy 2 tag `:<sha>` và `:latest`. Có cache `type=gha` → lần sau build nhanh.
  3. `deploy` (`environment: production`):
     1. Ghi private key và `known_hosts` từ secrets ra `~/.ssh`.
     2. `scp` `docker-compose.prod.yml` + `Caddyfile` lên VPS. File cấu hình nằm trong git, VPS luôn có bản mới nhất.
     3. `docker login ghcr.io` trên VPS, token truyền qua **stdin** (không lộ trong lệnh). `GITHUB_TOKEN` hết hạn khi job xong nên không phải giữ token lâu dài trên VPS.
     4. Trên VPS: `sed` sửa `IMAGE`, `IMAGE_TAG` trong `.env` → `compose pull app` → `logout` → `compose up -d --remove-orphans`.
     5. Gọi `curl 127.0.0.1:3000/health` tối đa 30 lần × 2s. Lên → dọn image cũ, xong. Không lên → in 100 dòng log của app, job đỏ.

```yaml
name: Deploy

on:
  push:
    branches: [main]
  workflow_dispatch: # cho phép bấm tay trên tab Actions

concurrency: # 2 lần push liền nhau: deploy lần lượt, không chồng lên nhau
  group: deploy-production
  cancel-in-progress: false

jobs:
  ci:
    uses: ./.github/workflows/ci.yml

  build:
    needs: ci
    runs-on: ubuntu-latest
    timeout-minutes: 15
    permissions:
      contents: read
      packages: write # để push image lên GHCR
    steps:
      - uses: actions/checkout@v4
      - name: Tên image (GHCR bắt buộc chữ thường)
        run: echo "IMAGE=ghcr.io/${GITHUB_REPOSITORY,,}" >> "$GITHUB_ENV"
      - uses: docker/setup-buildx-action@v3
      - uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - uses: docker/build-push-action@v6
        with:
          context: .
          push: true
          tags: |
            ${{ env.IMAGE }}:${{ github.sha }}
            ${{ env.IMAGE }}:latest
          cache-from: type=gha
          cache-to: type=gha,mode=max

  deploy:
    needs: build
    runs-on: ubuntu-latest
    timeout-minutes: 10
    environment: production
    permissions:
      contents: read
      packages: read # VPS dùng token của job này để pull image
    env:
      SSH_TARGET: ${{ secrets.VPS_USER }}@${{ secrets.VPS_HOST }}
      APP_DIR: /opt/gold-price
    steps:
      - uses: actions/checkout@v4

      - name: Cài SSH key
        run: |
          install -m 700 -d ~/.ssh
          echo "${{ secrets.VPS_SSH_KEY }}" > ~/.ssh/id_ed25519
          chmod 600 ~/.ssh/id_ed25519
          echo "${{ secrets.VPS_KNOWN_HOSTS }}" > ~/.ssh/known_hosts

      - name: Copy file compose + Caddyfile lên VPS
        run: scp docker-compose.prod.yml Caddyfile "$SSH_TARGET:$APP_DIR/"

      - name: Cho VPS đăng nhập GHCR (token chỉ sống trong job này)
        run: |
          echo "${{ secrets.GITHUB_TOKEN }}" \
            | ssh "$SSH_TARGET" docker login ghcr.io -u "${{ github.actor }}" --password-stdin

      - name: Pull image mới + khởi động lại
        run: |
          ssh "$SSH_TARGET" bash -s -- "$APP_DIR" "ghcr.io/${GITHUB_REPOSITORY,,}" "$GITHUB_SHA" <<'EOF'
          set -euo pipefail
          APP_DIR=$1 IMAGE=$2 TAG=$3
          cd "$APP_DIR"

          # Ghi tag vào .env để lần `docker compose up` sau (kể cả chạy tay) vẫn đúng bản này
          sed -i "s|^IMAGE=.*|IMAGE=$IMAGE|; s|^IMAGE_TAG=.*|IMAGE_TAG=$TAG|" .env

          docker compose -f docker-compose.prod.yml pull app
          docker logout ghcr.io
          docker compose -f docker-compose.prod.yml up -d --remove-orphans

          # Chờ app khoẻ: migration chạy lúc khởi động, lỗi thì /health không lên
          for i in $(seq 1 30); do
            if curl -fsS http://127.0.0.1:3000/health; then
              echo; echo "Deployed $TAG"
              docker image prune -f
              exit 0
            fi
            sleep 2
          done
          echo "App không khoẻ sau 60s"
          docker compose -f docker-compose.prod.yml logs --tail 100 app
          exit 1
          EOF
```

<a id="chuan-bi-vps"></a>

### Chuẩn bị VPS (làm một lần, bằng tay)

Ví dụ VPS Ubuntu 24.04, domain `gold-api.example.com`.

**1. Trỏ DNS:** tạo bản ghi `A` `gold-api.example.com` → IP VPS. Kiểm tra: `dig +short gold-api.example.com`.

**2. Cài Docker + tạo user `deploy`** (SSH vào VPS bằng root hoặc user có sudo):

```bash
curl -fsSL https://get.docker.com | sh
adduser --disabled-password --gecos "" deploy
usermod -aG docker deploy           # deploy chạy được docker không cần sudo
mkdir -p /opt/gold-price && chown deploy:deploy /opt/gold-price

ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw --force enable
```

> User trong group `docker` gần như có quyền root. Chỉ dùng user này cho deploy, key của nó chỉ để trong GitHub secrets.

**3. Tạo SSH key cho GitHub Actions** (chạy trên **máy bạn**, không phải VPS):

```bash
ssh-keygen -t ed25519 -f ~/.ssh/gold-deploy -C "github-actions-gold-price" -N ""
ssh-copy-id -i ~/.ssh/gold-deploy.pub deploy@<IP_VPS>
ssh -i ~/.ssh/gold-deploy deploy@<IP_VPS> docker ps    # phải chạy được, không hỏi mật khẩu
ssh-keyscan -H <IP_VPS>                                  # copy output, dùng cho VPS_KNOWN_HOSTS
```

**4. Tạo `/opt/gold-price/.env` trên VPS** (đăng nhập bằng user `deploy`). File này **không** nằm trong git:

```bash
# /opt/gold-price/.env
DOMAIN=gold-api.example.com
IMAGE=ghcr.io/<owner>/<repo>      # chữ thường; workflow tự ghi lại mỗi lần deploy
IMAGE_TAG=latest                  # workflow tự ghi SHA mỗi lần deploy

PORT=3000
LOG_LEVEL=info
CORS_ORIGIN=https://web-cua-ban.com
SOURCE_TIMEOUT_MS=5000
CACHE_TTL_MINUTES=60

POSTGRES_USER=app
POSTGRES_PASSWORD=<chuỗi ngẫu nhiên: openssl rand -hex 24>
POSTGRES_DB=gold
```

```bash
chmod 600 /opt/gold-price/.env
```

- **Không** ghi `DATABASE_URL` và `NODE_ENV` ở đây: `docker-compose.prod.yml` tự ghép `DATABASE_URL` từ `POSTGRES_*` và đặt `NODE_ENV=production`.
- `CORS_ORIGIN` đặt đúng domain web, đừng để `*` ở prod.
- Mật khẩu chỉ dùng chữ và số (ví dụ `openssl rand -hex`). Ký tự như `@`, `/`, `:` làm hỏng `DATABASE_URL`.

**5. Thêm secrets trên GitHub:** repo → Settings → Secrets and variables → Actions → New repository secret:

| Secret | Giá trị |
| --- | --- |
| `VPS_HOST` | IP hoặc hostname VPS |
| `VPS_USER` | `deploy` |
| `VPS_SSH_KEY` | Nội dung file `~/.ssh/gold-deploy` (**private** key, cả dòng `BEGIN`/`END`) |
| `VPS_KNOWN_HOSTS` | Output của `ssh-keyscan -H <IP_VPS>` |

`GITHUB_TOKEN` có sẵn, không cần tạo. Muốn bắt phải bấm duyệt trước khi deploy: Settings → Environments → `production` → Required reviewers.

**6. Lần deploy đầu:** push vào `main` (hoặc tab Actions → Deploy → Run workflow). Xong thì:

```bash
curl https://gold-api.example.com/health
curl https://gold-api.example.com/api/prices/vn
```

### Vận hành hằng ngày

| Việc | Lệnh (trên VPS, trong `/opt/gold-price`) |
| --- | --- |
| Xem log | `docker compose -f docker-compose.prod.yml logs -f app` |
| Đang chạy bản nào | `grep IMAGE_TAG .env` → so với commit SHA trên GitHub |
| **Quay lại bản cũ** | Cách 1: GitHub → Actions → mở lần deploy cũ đã xanh → Re-run job `deploy`. Cách 2 (tay): sửa `IMAGE_TAG=<sha cũ>` trong `.env` → `docker compose -f docker-compose.prod.yml up -d` |
| Đổi biến môi trường | Sửa `.env` → `docker compose -f docker-compose.prod.yml up -d` (compose tự tạo lại container) |
| Backup DB | `docker compose -f docker-compose.prod.yml exec -T db pg_dump -U app gold \| gzip > backup-$(date +%F).sql.gz` |
| Vào psql | `docker compose -f docker-compose.prod.yml exec db psql -U app gold` |

Backup tự động mỗi ngày: thêm dòng trên vào `crontab -e` của user `deploy` (nhớ `cd /opt/gold-price &&` ở đầu, và `%` trong crontab phải viết `\%`).

<a id="cam-bay-deploy"></a>

### Cạm bẫy khi deploy

- **Quên `packageManager` hoặc quên commit `pnpm-lock.yaml`** → CI báo lockfile lệch. Đổi dependency thì luôn commit cả lockfile.
- **Tên image có chữ hoa** (`ghcr.io/MyOrg/...`) → GHCR từ chối. Workflow dùng `${GITHUB_REPOSITORY,,}` (bash: đổi sang chữ thường).
- **VPS đã có Nginx** (ví dụ đang chạy `mini-app-server`) → cổng 80/443 bị chiếm, Caddy không chạy được. Khi đó xoá service `caddy` khỏi compose, thêm vào Nginx:

  ```nginx
  server {
    server_name gold-api.example.com;
    location / {
      proxy_pass http://127.0.0.1:3000;
      proxy_set_header Host $host;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
      proxy_set_header X-Forwarded-Proto $scheme;
    }
  }
  ```

  rồi `certbot --nginx -d gold-api.example.com` để có HTTPS.
- **Mở port DB ra ngoài** (`ports: "5432:5432"` trong compose prod) → bot quét mật khẩu Postgres liên tục. DB chỉ cần app gọi qua mạng nội bộ của compose.
- **Deploy có vài giây gián đoạn** lúc `up -d` thay container cũ bằng container mới. Với API giá vàng là chấp nhận được. Cần không gián đoạn thì phải chạy 2 bản app sau proxy (xem [Mở rộng sau](03-LICH-SU-POSTGRES.md#mo-rong)).
- **Scheduler chạy theo từng container**: chỉ chạy **1** replica app. Scale nhiều replica thì nguồn bị gọi nhiều lần hơn (xem [bước 6](02-GIA-VN-CACHE-TU-DONG.md#p1-b6)).
- Đặt `VPS_SSH_KEY` là **public** key (`.pub`) → `Permission denied (publickey)`. Secret phải là private key; public key nằm trong `~/.ssh/authorized_keys` trên VPS.

### Lỗi hay gặp khi deploy

| Triệu chứng | Nguyên nhân | Sửa |
| --- | --- | --- |
| CI: `lockfile is not up to date` / `packageManagerDependencies` | Sửa `package.json` (thêm gói, thêm `packageManager`) mà chưa cài lại | `pnpm install` ở máy rồi commit cả `pnpm-lock.yaml` |
| Prod: `unable to determine transport target for "pino-pretty"` | Prod chạy với `NODE_ENV=development` | Đặt `NODE_ENV=production` (`Dockerfile` ở trên đã đặt) |
| Deploy: `ENOENT: no such file or directory, scandir '/app/migrations'` | Image thiếu thư mục `migrations/` | `COPY migrations ./migrations` trong Dockerfile |
| Deploy: `denied` khi pull `ghcr.io/...` | VPS chưa login GHCR hoặc tên image có chữ hoa | Xem bước "đăng nhập GHCR" của job `deploy` ở trên và [Cạm bẫy khi deploy](#cam-bay-deploy) |
| Caddy không lấy được HTTPS | DNS chưa trỏ về VPS, hoặc cổng 80/443 bị chặn / đã có Nginx chiếm | `dig +short <domain>`, `ufw allow 80,443/tcp`, xem [Cạm bẫy khi deploy](#cam-bay-deploy) |

### Kiểm tra trước khi push (chạy ở máy)

```bash
docker build -t gold-price:local .                       # build được image
pnpm check && pnpm typecheck && pnpm test && pnpm build  # giống CI
```
