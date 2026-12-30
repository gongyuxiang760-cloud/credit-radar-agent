# CreditRadar 运维手册

面向云主机部署、远程维护与故障排查。默认拓扑：**Docker Compose（app + Caddy）+ 本地数据卷**。

## 1. 主机要求

| 项 | 最低 | 推荐 |
|---|---|---|
| CPU | 2 vCPU | 4 vCPU |
| 内存 | 4 GB | 8 GB |
| 磁盘 | 40 GB SSD | 100 GB SSD |
| 系统 | Ubuntu 22.04 / 24.04 | Ubuntu 24.04 |
| 网络 | 放行 80/443，可出网访问模型 API | 同左 |
| 软件 | Docker 24+、Compose v2 | 同左 |

单机可支撑数十名销售、数千份报告的内部使用；用户量或并发上升后，优先把 SQLite 换成 PostgreSQL，并把提醒调度拆为外置任务队列。

## 2. 首次部署

### 2.1 准备密钥

```bash
openssl rand -base64 48     # SESSION_SECRET
openssl rand -base64 32     # ENCRYPTION_KEY（必须 32 字节）
```

把结果写入 `.env`。`ENCRYPTION_KEY` 一旦用于加密后不要更换，否则历史原文无法解密；如必须轮换，先解密再重加密。

### 2.2 配置域名

- DNS A 记录：`credit.example.com → 云主机公网 IP`
- 安全组放行 80/443
- `.env`：`DOMAIN=credit.example.com`、`COOKIE_SECURE=1`
- 使用默认 `Caddyfile`，Caddy 自动申请 Let's Encrypt 证书

只有公网 IP、没有域名时：

```bash
cp Caddyfile.ip Caddyfile
# .env: COOKIE_SECURE=0
```

仅用于内网/演示；正式环境必须 HTTPS。

### 2.3 启动

```bash
git clone <repo> creditradar && cd creditradar
cp .env.example .env
vim .env
docker compose up -d --build
docker compose logs -f app
```

首次启动：

- 自动创建 `data/creditradar.db` 与 `data/uploads/`；
- `AUTO_SEED=1` 时导入 5 家演示企业与演示账号；
- 提醒调度启动，补扫一次到期提醒。

访问 `https://你的域名`，用 `admin@demo.local / demo1234` 登录，**立即在右上角用户菜单修改密码**。

生产空库：

```bash
# .env: AUTO_SEED=0
docker compose up -d --build
```

然后用管理 API 或数据库创建首个管理员（见 §6）。

## 3. 模型接入

```bash
LLM_BASE_URL=https://api.deepseek.com/v1
LLM_API_KEY=sk-...
LLM_MODEL=deepseek-chat
LLM_TIMEOUT_MS=60000
LLM_ALLOW_RAW=1
```

修改后：

```bash
docker compose up -d app
```

验证：

- 管理台 → 模型接入 →「测试连接」；
- 或 `curl` 管理 API（需登录 Cookie）：

```bash
curl -s -b cookie.txt -X POST https://域名/api/admin/model-test
# {"ok":true,"latencyMs":...,"model":"deepseek-chat",...}
```

无 key / 网络不通：

- 抽取自动回退规则；
- 话术自动回退模板；
- 上传与提醒不受影响。

合规要求「征信原文不出域」：

```bash
LLM_ALLOW_RAW=0
```

此时抽取只走规则；话术仍可调用模型（只发企业名、金额、到期日、阶段等必要字段）。

## 3.5 公网体验模式（可选）

只让客户用一个体验账号访问时：

```bash
PUBLIC_DEMO=1 \
SHOW_DEMO_ACCOUNTS=0 \
PUBLIC_DEMO_ACCOUNT=client@example.local \
DEMO_ACCESS_CODE=请设置访问码 \
node server/index.js
```

- 仅 `PUBLIC_DEMO_ACCOUNT` 允许登录；其他演示账号返回 403。
- `SHOW_DEMO_ACCOUNTS=0` 隐藏登录页演示账号列表。
- `DEMO_ACCESS_CODE` 非空时登录必须填写访问码。
- 公网测试请使用脱敏报告；不要把真实客户隐私上传到临时环境。

## 4. 备份与恢复

### 4.1 备份

```bash
./scripts/backup.sh
# 或
docker compose exec -T app node scripts/backup.js
```

产物：

```
data/backups/creditradar-20261125020000.db
data/backups/uploads-20261125020000.tgz
```

- 数据库用 `VACUUM INTO` 生成一致性快照；
- 上传文件单独打包；
- 自动清理 14 天前备份。

建议 cron：

```cron
0 2 * * * cd /opt/creditradar && ./scripts/backup.sh >> /var/log/creditradar-backup.log 2>&1
```

并把 `data/backups/` 同步到异地对象存储（加密后上传）。

### 4.2 恢复

```bash
docker compose stop app
cp data/backups/creditradar-20261125020000.db data/creditradar.db
rm -rf data/uploads && tar -xzf data/backups/uploads-20261125020000.tgz -C data
docker compose start app
```

或：

```bash
./scripts/restore.sh data/backups/creditradar-20261125020000.db
```

恢复后检查：

```bash
curl -s https://域名/api/health
docker compose logs --tail=50 app
```

## 5. 日常维护

### 5.1 健康检查

```bash
curl -s https://域名/api/health
docker compose ps
docker compose logs --tail=200 app
```

`/api/health` 返回 `status: ok`、版本、模型是否配置。Docker 自带 HEALTHCHECK，`docker compose ps` 会显示 healthy/unhealthy。

### 5.2 提醒调度

- 应用内 cron 每 10 分钟检查一次；
- 到达管理台设置的「每日提醒时刻」（默认 08:30）后，每天只跑一次；
- 启动时补扫一次；
- 管理台「立即运行提醒扫描」可手动触发；
- 日志关键字：`[reminders]`。

排查「为什么没有提醒」：

1. 贷款是否 `status = settled`（已结清不提醒）；
2. 机会是否 `won/lost`（关闭的机会不提醒）；
3. 到期日是否为空；
4. 提醒是否已存在（唯一键 `loan_id + tier` 幂等）；
5. 当前日期是否已过该档位（会在最近档位补触发）；
6. 查看管理台「上次运行」与 `[reminders]` 日志。

### 5.3 用户与权限

- 管理台可查看用户、团队、报告数、开放机会数；
- 修改密码：用户菜单 → 修改密码；
- 管理员重置他人密码：

```bash
curl -s -b admin-cookie.txt -X POST -H 'Content-Type: application/json' \
  -d '{"newPassword":"NewPass123"}' \
  https://域名/api/admin/users/4/password
```

- 团队/角色变更目前通过数据库或后续用户管理 API；变更后让用户重新登录。

### 5.4 审计

管理台 → 审计日志，或：

```bash
curl -s -b admin-cookie.txt https://域名/api/admin/audit?limit=100 | jq
```

记录：登录、上传、查看原文、下载、贷款修改、机会阶段、话术生成、提醒完成/顺延/取消、设置变更、密码修改。

审计日志默认长期保留；如数据量大，按企业合规要求做归档与清理。

### 5.5 升级与回滚

```bash
git pull
docker compose up -d --build
docker compose logs -f app
```

升级前先备份。回滚：

```bash
git checkout <previous-tag>
docker compose up -d --build
# 如 schema 有变更，用备份恢复数据库
```

SQLite schema 使用 `CREATE TABLE IF NOT EXISTS` + `ensureColumn` 做向前兼容；涉及删除列的变更需要显式迁移。

## 6. 生产空库初始化

`AUTO_SEED=0` 时数据库为空，需要创建管理员。可在容器内执行：

```bash
docker compose exec -T app node --input-type=module -e "
import bcrypt from 'bcryptjs';
import { run, get } from './server/db.js';
const hash = bcrypt.hashSync('ChangeMe123', 10);
const team = run(\"INSERT INTO teams (name) VALUES ('总部')\").lastInsertRowid;
run(\"INSERT INTO users (name,email,password_hash,role,team_id,title) VALUES (?,?,?,?,?,?)\", '管理员','admin@company.com',hash,'admin',team,'系统管理员');
console.log('created', get('SELECT id,email FROM users WHERE email=?', 'admin@company.com'));
"
```

登录后立即改密码，再创建团队与销售账号（可复用上面的 SQL，把 role 改为 `manager`/`sales`）。

## 7. 故障排查

| 现象 | 可能原因 | 处理 |
|---|---|---|
| 登录后立刻 401 / Cookie 不生效 | HTTPS 下 `COOKIE_SECURE=0`，或 HTTP 下 `COOKIE_SECURE=1` | 按协议设置并重启 |
| 上传返回 422「需要 OCR」 | 扫描件/图片 PDF 无文字层 | 换文字版 PDF；后续接 OCR |
| 上传返回 422「未检测到有效文字」 | PDF 文字层为空 | 同上 |
| 模型一直回退 | key 错误、网络不通、余额不足 | 管理台测试连接；看 `[scripts] LLM fallback` 日志 |
| 提醒重复 | 手动改过数据库唯一键 | 检查 `UNIQUE(loan_id, tier)` 是否存在 |
| 提醒不生成 | 贷款已结清/机会关闭/到期日为空 | 按 §5.2 排查 |
| 数据库 locked | 并发写或备份冲突 | 等待重试；避免同时跑多个 seed |
| 端口被占用 | 8787 已有进程 | `lsof -i :8787`，改 `PORT` 或停旧进程 |
| Caddy 证书失败 | DNS 未生效 / 80 被占用 | `dig 域名`；`docker compose logs caddy` |
| 页面 404 | 未构建 `public/` | `npm run build` 或 `docker compose up --build` |
| 中文文件名乱码 | 旧版本 multer 编码 | 已修复；确认使用当前版本 |

日志：

```bash
docker compose logs -f app
docker compose logs -f caddy
```

## 8. 安全清单（上线前）

- [ ] 修改所有演示账号密码，或删除演示账号（`AUTO_SEED=0` + 空库初始化）。
- [ ] `SESSION_SECRET`、`ENCRYPTION_KEY` 为随机值，未提交到仓库。
- [ ] 全站 HTTPS；`COOKIE_SECURE=1`。
- [ ] 云主机安全组只开放 80/443 与运维白名单 SSH。
- [ ] 模型 API key 只放 `.env`，不写前端、不进日志。
- [ ] 按企业要求设置 `LLM_ALLOW_RAW`。
- [ ] 每日备份 + 异地副本 + 每季度恢复演练。
- [ ] 审计日志接入企业日志平台（可选）。
- [ ] 明确征信数据留存期与删除流程。
- [ ] 真实客户样例、评测结果与导出数据不提交仓库、不打进镜像。
- [ ] 对外话术人工确认；不自动发送。

## 9. 远程维护边界

- 只通过 SSH（建议跳板机/VPN + 密钥登录）操作云主机；
- 应用内管理台不提供 shell、不提供任意 SQL；
- 备份脚本只读写 `data/`；
- 模型密钥只从环境变量读取，管理台只显示是否配置，不回显 key；
- 高风险动作（删除报告、批量导出）当前未开放；如需开放，必须加二次确认与审计。
