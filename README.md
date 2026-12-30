# CreditRadar · 企业征信续贷机会雷达

把一份企业征信报告，变成一串可执行的续贷动作：**抽取贷款与到期日 → 生成续贷/置换机会 → 90/60/30/7 天提醒销售 → 给出话术与下一步动作 → 团队/全公司机会漏斗**。

面向三类用户：

| 角色 | 看什么 | 能做什么 |
|---|---|---|
| 销售（电销/面销/客户经理） | 我的客户、我的提醒、我的机会 | 上传征信、查到期、生成话术、记录跟进 |
| 中层管理者 | 本团队漏斗、团队到期与风险 | 查看团队机会、指派归属、复盘转化 |
| 公司经营者 | 全公司漏斗、全量到期与风险 | 查看全公司、配置系统与审计 |

> 本项目为可运行的企业内部提效原型：单机 Docker 部署、Web GenUI 对话、SQLite 持久化、可选公网大模型、全程审计。征信数据为合成演示数据。

## 0. 体验方式

本项目为**本地可运行演示**：按下方「三分钟演示」启动后访问 `http://127.0.0.1:5173`，使用内置合成样例与三个角色账号即可完整体验。原临时公网体验已下线，仓库不包含任何公网地址、访问码或真实客户数据。

## 1. 三分钟演示

```bash
npm install
npm run seed          # 导入 5 家样例企业、14 笔贷款、45 条提醒（会清空本地演示库）
npm run dev           # API :8787 + Vite :5173
```

打开 <http://127.0.0.1:5173>，用演示账号一键登录：

| 账号 | 姓名 | 角色 | 数据范围 |
|---|---|---|---|
| `admin@demo.local` | 周总 | 经营者 | 全公司 |
| `manager1@demo.local` | 刘敏 | 华东一部主管 | 本团队 |
| `manager2@demo.local` | 赵强 | 华东二部主管 | 本团队 |
| `sales1@demo.local` | 张伟 | 客户经理 | 本人客户 |
| `sales2@demo.local` | 王磊 | 客户经理 | 本人客户 |
| `sales3@demo.local` | 李娜 | 客户经理 | 本人客户 |
| `sales4@demo.local` | 陈静 | 客户经理 | 本人客户 |

密码统一为 `demo1234`。

演示路径：

1. **对话**：问「本月有哪些贷款到期？」→ 到期图表 + 明细表；问「苏州恒锐的征信提取出了什么？」→ 企业卡 + 提醒 + 下一步动作。
2. **征信库**：点开苏州恒锐 → 5 笔贷款、金额、余额、到期日、置信度与字段级复核；可修正到期日并自动重算提醒。
3. **提醒中心**：6 条今日触发（T-7 / T-30 / T-60 / T-90 / 逾期），点「生成话术」→ 续贷确认 / 置换方案 / 异议处理，电话 / 微信 / 当面。
4. **看板**：未来 12 个月到期分布、90 天内到期金额、风险企业、团队漏斗。
5. **管理台**：模型状态、提醒调度、用户与团队、审计日志。

---

## 2. 功能清单

### 2.1 征信抽取

- 支持 **文字版 PDF / DOCX / TXT / CSV**；扫描件会明确提示需要 OCR。
- 规则抽取：企业名称、统一社会信用代码、行业、地区、注册资本、法人、贷款机构、业务种类、授信金额、余额、发放日、到期日、担保方式、五级分类、利率、状态、逾期天数、对外担保、查询记录、风险提示。
- 可选大模型做语义补全与校验；模型失败自动回退规则，不阻塞上传。
- 合计校验：报告里的「未结清 N 笔 / 授信总额 / 贷款余额」与逐笔抽取结果交叉核对，不一致标记 `needs_review`。
- 字段级置信度与人工修正：到期日、金额、余额、状态均可改，改完自动重算提醒。
- 原文 AES-256-GCM 加密落盘；查看原文、下载、修改均写审计日志。

### 2.2 机会与提醒

- 每笔在贷贷款自动建立机会，按剩余天数生成下一步动作。
- 提醒档位：**T-90 / T-60 / T-30 / T-7**；可在管理台开启「最后一个月每周提醒」（T-23/16/9/2）。
- 逾期贷款自动生成 `OVERDUE` 提醒。
- 唯一键 `loan_id + tier` 幂等；重复扫描不重复生成；通知按 `user_id + reminder_id` 去重。
- 系统在某个档位之后才接入时，会把「最近一个已错过的档位」立即补触发，避免静默漏提醒。
- 提醒完成自动写入机会跟进时间线；贷款标记已结清会取消全部未触发提醒。

### 2.3 话术与动作

- 三个场景：**续贷确认 / 置换方案 / 异议处理**。
- 三个渠道：**电话 / 微信 / 当面**。
- 模板版开箱可用；配置模型后由模型结合企业、银行、金额、到期日、阶段、历史跟进生成。
- 合规提示固定输出：不承诺放款、不夸大利率、不诱导违规挪用、征信查询须授权。
- 只生成不自动发送；对外沟通必须人工确认。

### 2.4 看板与漏斗

- **到期看板**：未来 12 个月按金额/笔数聚合；点月份下钻到企业清单。
- **征信库**：全量报告、行业、地区、贷款笔数、授信、余额、最近到期、风险、归属、解析状态。
- **机会漏斗**：待触达 → 已触达 → 需求确认 → 方案沟通 → 银行审批 → 续贷/放款 / 已流失；含加权管道、转化率、客户经理排行、阶段停留天数。
- **权限**：销售本人、主管本团队、经营者全公司；所有列表与看板共用同一套权限过滤。

### 2.5 GenUI 对话

- Agent 输出 **声明式 block**，不是 HTML/JSX：
  `credit_extract` / `maturity_timeline` / `table` / `reminder_list` / `company_card` / `action_plan` / `script_card` / `funnel` / `kpi_grid` / `callout` / `upload_prompt`。
- 客户端按白名单渲染可信组件；未知 block 降级为 JSON。
- 对话内可直接「查看报告 / 生成话术 / 完成提醒 / 顺延 / 打开机会」。

---

## 3. 架构

```
┌──────────────────────────────────────────────────────────────┐
│ Web (React + Vite)                                           │
│  对话 GenUI · 看板 · 征信库 · 提醒中心 · 漏斗 · 管理台        │
└───────────────────────────┬──────────────────────────────────┘
                            │ HTTPS / JSON / Cookie Session
┌───────────────────────────▼──────────────────────────────────┐
│ Node 24 + Express                                            │
│  Auth / RBAC · 上传 · 抽取 · 机会 · 提醒 · 漏斗 · Agent · 审计 │
│  ┌───────────────┐  ┌──────────────┐  ┌──────────────────┐  │
│  │ 规则抽取       │  │ LLM Adapter  │  │ 提醒调度 cron     │  │
│  │ (确定性)       │  │ (可替换/降级) │  │ (幂等 + outbox)  │  │
│  └───────────────┘  └──────────────┘  └──────────────────┘  │
└───────────────────────────┬──────────────────────────────────┘
                            │
┌───────────────────────────▼──────────────────────────────────┐
│ SQLite (WAL) + 加密文件卷                                     │
│  companies / reports / loans / opportunities / reminders /    │
│  interactions / notifications / audit_logs / agent_runs       │
└──────────────────────────────────────────────────────────────┘
```

### 3.1 形态：Hybrid

- **Workflow 固定主流程**：文件接收 → 解析 → 字段校验 → 到期计算 → 提醒排程 → 漏斗聚合 → 权限过滤。
- **Agent 负责局部判断**：非标准版式语义抽取、风险解释、话术生成、下一步建议、对话式查询。
- **人工闸门**：对外话术只生成不发送；阶段推进、金额确认、提醒关闭由人确认。

依据：
【Handbook 第 3 章 §3.1.3 四类构建入口解决不同责任问题】原文：「步骤、分支和异常在设计时已经明确的任务，更适合使用 Workflow；执行路径必须根据中间结果和环境反馈动态决定时，可以由 Agent 持有部分决策权；高风险主流程稳定、局部判断复杂的任务，则可以使用 Hybrid，由 Workflow 固定审批、交易和发布边界，由 Agent 负责检索、分析和方案生成。」
出处：<https://app.notion.com/p/3feac1368be7810dbc85dd304236a257>

### 3.2 五类信息对象

| 对象 | 落点 |
|---|---|
| Context | 每次对话/抽取只带当前客户与任务片段 |
| State | SQLite 外置：报告、贷款、机会、提醒、跟进、审计 |
| Memory | 预留（二期：销售偏好、客户历史决策） |
| Knowledge | 话术模板、银行偏好、征信解析规则 |
| Skill | 抽取、话术、漏斗复盘，作为版本化能力资产 |

依据：
【Handbook 第 2 章 §2.2.3】原文：「如果压缩、截断或模型误读能够改变任务事实，任务就失去了可恢复性，长任务与多智能体协作也无从谈起。」
出处：<https://app.notion.com/p/3feac1368be781138590e8ab98598466>

### 3.3 权限与影响半径

- 销售仅本人；主管本团队；经营者全公司；管理员配置与审计。
- 模型只接收任务所需字段；设置 `LLM_ALLOW_RAW=0` 可完全关闭「原始征信发公网模型」，只走规则抽取。
- 征信原文加密；查看/下载/修改留痕；对外发送 HITL。

依据：
【Handbook 第 2 章 §2.1.3 原则四】原文：「自主性必须与权限和可验证性匹配。Agent 获得的工具、网络、数据和凭证越多，潜在的影响半径（Blast Radius）越大。系统应通过最小权限、短期凭证、网络出站控制、Sandbox 隔离、结果校验和高风险动作审批共同建立边界。」
出处：<https://app.notion.com/p/3feac1368be781138590e8ab98598466>

---

## 4. 本地开发

要求：Node.js ≥ 22（推荐 24），npm。

```bash
npm install
npm run seed            # 可选：空库启动时服务也会自动导入
npm run dev             # 前端 5173，API 8787
```

其他命令：

```bash
npm run build           # 构建到 public/
npm start               # 生产模式启动，服务 public/ + API
npm test                # 规则抽取/日期/话术单元测试
npm run eval            # 合成样例黄金集，输出 eval/last-report.json
npm run smoke           # API 冒烟：权限、看板、提醒、GenUI、话术
```

### 4.1 环境变量

复制 `.env.example` 为 `.env`：

```bash
cp .env.example .env
```

关键项：

| 变量 | 说明 |
|---|---|
| `SESSION_SECRET` | 会话签名密钥，生产必须修改 |
| `ENCRYPTION_KEY` | 32 字节 base64 或 64 位 hex；留空则由 SESSION_SECRET 派生（仅演示） |
| `COOKIE_SECURE` | HTTPS 设 `1`；纯 HTTP 演示设 `0` |
| `AUTO_SEED` | 空库自动导入演示数据；生产空库设 `0` |
| `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL` | OpenAI-compatible 接口；留空则规则 + 模板模式 |
| `LLM_ALLOW_RAW` | `0` 表示抽取阶段不把征信原文发给模型 |
| `DOMAIN` | Caddy 自动 HTTPS 域名 |

### 4.2 模型接入

默认适配 OpenAI-compatible `/chat/completions`：

```bash
LLM_BASE_URL=https://api.deepseek.com/v1
LLM_API_KEY=sk-...
LLM_MODEL=deepseek-chat
```

- 抽取：`response_format=json_object`，失败自动重试一次，再失败回退规则。
- 话术：输出 JSON（scripts + next_actions），不足 4 条或解析失败回退模板。
- 管理台「模型接入 → 测试连接」可验证 key 与网络。
- **公网演示已配置 DeepSeek**：规则抽取仍是主链路（金额/到期日不让模型猜）；模型用于 AI 解读、个性化话术、非标准版式语义抽取与自由问答。
- **没有 key 时系统仍完整可用**：人行标准版式由规则抽取完成；非标准版式可用「手动补录」兜底。

---

## 5. 云主机部署（Docker Compose + Caddy）

### 5.1 有域名（推荐，自动 HTTPS）

```bash
# Ubuntu 22.04/24.04，2C4G 起，4C8G 推荐
sudo apt update && sudo apt install -y docker.io docker-compose-v2 git
git clone <your-repo> creditradar && cd creditradar
cp .env.example .env
# 编辑 .env：DOMAIN、SESSION_SECRET、ENCRYPTION_KEY、LLM_API_KEY、COOKIE_SECURE=1
docker compose up -d --build
docker compose logs -f app
```

DNS 把 `DOMAIN` A 记录指向云主机；放行 80/443。首次启动会自动建库并导入演示数据（`AUTO_SEED=1`）。访问 `https://你的域名`。

### 5.2 只有公网 IP（HTTP 演示）

```bash
cp Caddyfile.ip Caddyfile
# .env 中 DOMAIN 可留空，COOKIE_SECURE=0
docker compose up -d --build
```

访问 `http://公网IP`。**仅用于内网/演示，正式使用必须上 HTTPS。**

### 5.3 远程维护

```bash
docker compose logs -f app             # 应用日志
docker compose ps                      # 容器状态
curl -s https://域名/api/health        # 健康检查
docker compose exec app node scripts/backup.js   # 备份
./scripts/backup.sh                    # 宿主机入口，备份到 data/backups
```

- 管理台：`/api/admin/stats`、用户与团队、审计日志、模型测试、手动提醒扫描。
- 升级：`git pull && docker compose up -d --build`；数据在 `./data` 卷，不会丢。
- 备份建议：每日 02:00 `cron` 执行 `./scripts/backup.sh`，保留 14 天；异地再同步一份。
- 恢复：`./scripts/restore.sh data/backups/creditradar-YYYYMMDDHHMMSS.db`。

详细步骤见 [docs/runbook.md](docs/runbook.md)。

---

## 6. 数据与评测

### 6.1 数据模型（核心表）

| 表 | 作用 |
|---|---|
| `companies` | 企业主体（名称、USCC、行业、地区、注册资本、法人） |
| `credit_reports` | 一次上传/导入；原文密文、解析 JSON、置信度、状态、归属 |
| `loans` | 逐笔贷款；金额、余额、到期日、担保、五级分类、逾期天数 |
| `opportunities` | 机会；阶段、金额、概率、下一步动作、负责人 |
| `reminders` | 提醒；tier、计划时间、状态、payload、唯一键 |
| `interactions` | 跟进记录；电话/微信/当面/备注/提醒完成 |
| `notifications` | 站内通知；按 user + reminder 去重 |
| `audit_logs` | 登录、上传、查看原文、下载、修改、提醒操作 |
| `agent_runs` | 对话 trace：意图、block 类型、耗时、模型 |

### 6.2 黄金集

`samples/pdf/` 下 5 份合成企业征信；`eval/golden.json` 是字段级期望值。

```bash
npm run eval
```

当前结果：**76/76 字段，100.00%**（企业名、USCC、贷款笔数、每笔金额/余额/到期日/状态）。

除合成样例之外，抽取器还支持按 PDF 文字坐标重建表格行（`parsePbocLoans`），用于处理多页表格、跨页行、循环透支与授信信息干扰。评测请始终使用**脱敏或合成样例**；真实客户征信不得提交仓库或打进镜像。

【Handbook 第 21 章 §21.1】原文：「黄金数据集是一组经过业务确认的任务：既有题目，也有判断任务是否完成的依据。」
出处：<https://app.notion.com/p/3feac1368be781de948fe7897f539b5c>

合成样例：`samples/pdf/` + `eval/golden.json`。

验收时把你的**脱敏样例**放入 `samples/pdf/`，在 `eval/golden.json` 增加期望字段，再跑 `npm run eval`。其他版式接入时，可配置 `LLM_API_KEY` 走语义抽取，并按版式补充规则与黄金集。扫描件需要 OCR，本期未接。

---

## 7. API 摘要

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/login` | 登录，写入 httpOnly Cookie |
| GET | `/api/auth/me` | 当前用户与数据范围 |
| POST | `/api/reports/upload` | 上传征信，multipart `file`，可带 `ownerId` |
| GET | `/api/reports` | 报告列表，支持 `q/month/risk/ownerId` |
| GET | `/api/reports/:id?raw=1` | 报告详情；`raw=1` 解密原文并审计 |
| PATCH | `/api/reports/:reportId/loans/:loanId` | 修正贷款并重算提醒 |
| GET | `/api/reminders?status=open` | 提醒列表 |
| POST | `/api/reminders/:id/done` | 完成提醒，写跟进 |
| POST | `/api/reminders/:id/snooze` | 顺延 |
| GET | `/api/opportunities` | 机会列表 |
| PATCH | `/api/opportunities/:id` | 阶段/下一步/金额 |
| POST | `/api/opportunities/:id/scripts` | 生成话术 |
| POST | `/api/opportunities/:id/interactions` | 记录跟进 |
| GET | `/api/dashboard` | 看板聚合 |
| GET | `/api/funnel` | 漏斗 |
| POST | `/api/chat` | GenUI 对话 |
| GET | `/api/health` | 健康检查 |

所有业务接口需登录；管理接口需 `admin`。

---

## 8. 安全与合规

- 征信文件 AES-256-GCM 加密存储；密钥只从环境变量读取，不落库。
- 会话 Cookie `httpOnly + SameSite=Lax`；生产 `Secure`。
- 登录限流；跨站请求拦截；Helmet 安全头。
- 查看原文、下载、修改、提醒操作、登录均写审计日志。
- 对外话术只生成不发送；不承诺放款/利率；征信查询需授权提示。
- 公网模型默认只发任务所需字段；`LLM_ALLOW_RAW=0` 可关闭原文出域。
- 演示数据为合成数据，不构成真实征信结论。

**上线前必须做**：改初始密码、设 `SESSION_SECRET`/`ENCRYPTION_KEY`、上 HTTPS、关 `AUTO_SEED`（或删演示账号）、配备份、按企业合规要求做数据分级与留存。

---

## 9. 非目标（本期不做）

- 不对接人行征信接口，只处理上传件。
- 不自动外呼/自动发微信；只生成待确认话术。
- 不做完整 CRM（客户、合同、回款、佣金）。
- 不做移动 App（响应式 Web）。
- 不做扫描件 OCR（会明确提示；可接 OCR 服务扩展）。
- 不做多租户 SaaS 计费。

---

## 10. 目录

```
server/            API、抽取、提醒、Agent、数据库
web/               React 前端（Vite）
samples/pdf/       5 份合成征信 PDF + TXT（演示种子）
eval/              黄金集与评测脚本
scripts/           样例生成、截图、备份/恢复
test/              单元测试
docs/              架构决策、验收、运维手册、截图
Dockerfile        多阶段构建
docker-compose.yml app + Caddy
```

---

## 10.5 命令行演示

```bash
./scripts/start-demo.sh          # 本地启动三角色演示（无访问码）
./scripts/cli-demo.sh tour       # 登录 + 看板 + 征信库 + 提醒 + AI 问答 + 话术
./scripts/cli-demo.sh open       # 打开浏览器并自动登录
```

默认账号 `manager1@demo.local / demo1234`；可用 `EMAIL`、`PASSWORD`、`BASE_URL` 覆盖。

## 11. 依据与文档

- 架构决策记录：[docs/ADR.md](docs/ADR.md)
- 验收手册（脱敏版）：[docs/acceptance-client.md](docs/acceptance-client.md)
- 运维手册：[docs/runbook.md](docs/runbook.md)
- 演示脚本：[docs/demo-script.md](docs/demo-script.md)
- 分期规划：[docs/roadmap.md](docs/roadmap.md)

本项目遵循 2026《AI Agent Handbook》的「需求与架构推导 → 构建与运行 → 测试与调优」三步流程；关键判断在 ADR 中逐条给出章节与原文引用。
