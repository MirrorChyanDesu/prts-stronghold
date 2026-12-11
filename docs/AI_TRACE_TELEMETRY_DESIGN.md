# PRTS Stronghold · 3.2.5 备战步级脱敏轨迹采集与默认上传设计规格（M0.5）

> 本文档由 `06｜需求预演 & 产品想法` 归档，作为 **`v3.2.5` 重打包（发布前窗口）** 的 `01｜总控 & 四端客户端` 与 `02｜网页广场 & 云端服务` 联调唯一接口契约。
>
> **核心原则**：
> 1. **底壳极简、热更全控**：原生底壳（Python `stats.py` + Android `BattleCaptureState.java`）仅追加只增不改字段 `prep_trace`；所有脱敏过滤、抽样率、攒批策略、上传开关与端点全放前端热更层（`src/desktop/aiTraceReporter.ts`），后续调整走 `3.2.5-pN` 热更，无需再重打底壳。
> 2. **绝对零 PII + 透明知情**：严禁上传原始战报 JSON；严格白名单剔除四席玩家昵称、账号字节、UID、IP、本机路径、房间号与精确墙钟时间；默认开启，但在设置页与更新说明中坦诚明示并支持一键关闭（主匿名统计开关关闭即连带停传）。
> 3. **物理隔离 + 零扣费熔断**：云端新建独立 R2 桶 `prts-ai-traces`（严禁混用 8GB 媒体桶 `prts-stronghold-media`，零字节进 D1 正文），配 30 天对象过期规则、5 局客户端 gzip 攒批与严格日熔断。

---

## 1. 原生底壳层增量契约：`prep_trace`（`01` 负责，Python + Android 同构）

### 1.1 采集范围与防膨胀硬上限
- **采集对象**：仅记录**本机席位（`self_seat`）**在备战期每次收到 `down 306 / 354`（`set_shops`）或棋盘状态变更（`update_board_status`）时的精简帧。
- **变更去重**：计算关键状态签名 `(round, shop_level, coin, free_refresh_cnt, refresh_seq, goods_type, special_refresh, skill_status, shop, pieces, piece_equips, positions, pos_meta, equips, traps, raw_bonds)`，仅当与上一帧不同时追加，跳过无变化心跳帧。
- **硬上限**：单局最多追加 **`800` 帧**（覆盖 99%+ 完整 15 回合高经济 R14/R15 对局不断尾）；达到上限后停止追加，并在战报顶层置 `prep_trace_truncated: true`（未截断则不写或为 `false`）。
- **零回归铁律**：不修改 `lineups`、`round_lineups`、`prep_reminders`、`deck_pool` 等任何既有字段格式；老战报无 `prep_trace` 时前端平滑兼容。

### 1.2 单帧 Schema（顶层字段名：`prep_trace`）
Python（[electron/prts_battle_core/stats.py](file:///D:/download/prts-stronghold-main-embed/electron/prts_battle_core/stats.py)）与 Android（[android/src/com/prts/stronghold/mobile/BattleCaptureState.java](file:///D:/download/prts-stronghold-main-embed/android/src/com/prts/stronghold/mobile/BattleCaptureState.java)）输出完全一致的紧凑 JSON 结构：

```json
{
  "s": 1,
  "r": 5,
  "t": 18420,
  "lv": 4,
  "c": 12,
  "fr": 1,
  "rq": 3,
  "gt": 0,
  "sr": 0,
  "sk": [1, 0, 0, 1, 2],
  "sh": [[0, 3, 1042, 0]],
  "p": [[101, 2005, 65537, 1, 0, [301]]],
  "eq": [[305, 4012]],
  "bd": [[6, 12, 2]]
}
```

| 键 | 含义 | 类型与约定 |
|---|---|---|
| `s` | 帧序号 | `int`（`1..800`） |
| `r` | 回合号 | `int`（`1..15`） |
| `t` | 相对毫秒差 | `int >= 0`（相对本局首条 `prep_trace` 帧的单调时钟差，**禁止存墙钟 Unix 时间戳**） |
| `lv` | 商店等级 | `int`（`0..6`） |
| `c` | 当前金币 | `int`（未知传 `-1`） |
| `fr` | 免费刷新剩余次数 | `int`（未知传 `0`） |
| `rq` | 商店刷新序号 `refresh_seq` | `int` |
| `gt` | `goods_type` | `int` |
| `sr` | `special_refresh` | `int` |
| `sk` | 策略主动技状态（可选） | `[is_active(0/1), cost, used, limited, available_round]` |
| `sh` | 商店货架 | `Array<[slot, price, chess_id, frozen(0/1)]>` |
| `p` | 场上+备战席干员 | `Array<[inst_id, chess_ident, position_or_-1, pos_meta_b0, pos_meta_b1, equip_ids[]]>` |
| `eq` | 装备栏/未穿戴装置 | `Array<[inst_id, chess_ident]>` |
| `bd` | 本机盟约层数（可选） | `Array<[bond_ident, base_stacks, temp_stacks]>`（仅记录总层或激活盟约） |

---

## 2. 客户端脱敏、采样、攒批与上传契约（`01` 负责，前端热更层）

### 2.1 隐私开关与透明说明
- 复用既有匿名统计开关 `isMetaTelemetryEnabled()` 作为总开关，并在设置页同一分区补充清晰透明说明（默认开启，无需阻塞首启弹窗）：
  - 文案口径（零内部技术术语）：*「开启后会在对局结束时上传完全脱敏的对局统计与备战流程摘要（绝不含玩家昵称、游戏账号、UID 或任何聊天内容），用于完善全服环境周报与后续智能推荐，随时可一键关闭。」*
  - 可选提供独立子开关 `prts:ai-trace-enabled:v1`（默认 `true`，总开关关闭时强制一并关闭）。

### 2.2 资格过滤与分层采样（`src/desktop/aiTraceReporter.ts`）
对局结算落盘触发构建，按顺序过滤：
1. 总开关关闭 → 跳过；
2. 标记为本地托管局（`autopilot === true`）→ 强制跳过；
3. `modeId` 为 `mode_training_2`（入门协议）或 `mode_solo_stage`（单人作战关卡）→ 跳过；
4. `maxRound < 6` 或 `!Array.isArray(prep_trace)` 或 `prep_trace.length < 3` → 跳过；
5. **去重防重复**：沿用 `seatDedupeHash`（32 位 hex SHA-256），本地去重列表已存在则跳过；
6. **确定性分层采样**（用 `parseInt(traceId.slice(0, 4), 16) % 100`）：
   - 高价值局（`mode_multi_abyss` 终极模拟、`mode_multi_hard` 绝境模拟、`mode_single_15..20` 规程 15–20、或 `clearedR14 || clearedR15`）：**100% 采集**；
   - 其他有效局（险境/标准/规程 1–14/极速模拟未通关）：**25% 采样**（`< 25`）。

### 2.3 零 PII 白名单载荷 `TraceRecordV1`
客户端必须逐字段从结构化模型重建 `TraceRecordV1`，**严禁透传原始战报对象**，绝不得包含 `players` / `accounts` / 昵称 / UID / IP / 房间号 / 本机路径 / 墙钟时间戳：

```ts
export interface TraceRecordV1 {
  v: 1;
  traceId: string;           // 32-hex SHA-256 去重键
  catalogVersion: string;    // 如 "seq1"
  playType: 'ally' | 'solo';
  modeId: string;            // 官方 mode_id
  stageId: string;           // 地图/关卡 ID
  bossId: string;
  hiddenBossId: string;
  bannedBonds: string[];
  selfSeat: number;          // 1..4 匿名席位序号
  strategistId: string;      // 策略分队 ID
  maxRound: number;          // 6..15
  clearedR14: boolean;
  clearedR15: boolean;
  prepTraceTruncated?: boolean;
  prepTrace: PrepTraceFrame[];
  rounds: Array<{
    r: number;
    hp?: Record<string, number>;      // 仅 "1".."4" -> hp
    leaks?: Record<string, number>;   // 仅 "1".."4" -> leak count
    bossDmg?: Record<string, number>; // 仅 "1".."4" -> boss damage
    boards?: Record<string, Array<[number, number, number, number, number[]]>>;
    bonds?: Record<string, Array<[string, number, number]>>;
  }>;
}
```

### 2.4 本地攒批与 gzip 上传（`src/shared/plazaApi.ts`）
- **本地队列**：持久化在 `localStorage`（key: `prts:ai-trace-queue:v1`，硬上限 **`8` 条且总字符预算 `<= 1.8 MiB`**，写满或触发 `QuotaExceededError` 时 FIFO 丢最旧，绝不撑爆 5 MiB `localStorage` 配额）；
- **触发发送条件**（任一满足即打包发送最多 `5` 条，且单批解压前 NDJSON 控制在 `<= 1.5 MiB` 内）：
  1. 队列长度 `>= 5` 或队列未压缩总字节 `>= 900 KiB`；
  2. 队列最早一条距今 `>= 6` 小时（或应用进入结算且距上次成功/尝试发送 `>= 30` 分钟且队列 `>= 1`）；
- **打包与压缩**：将本批 `1..5` 条序列化为 NDJSON（每行一条 JSON），优先使用浏览器/Electron 原生 `CompressionStream('gzip')` 压缩（带 `Content-Encoding: gzip`），若运行环境不支持则发送明文 UTF-8 NDJSON；
- **请求格式**：
  - `POST /api/v1/ai-traces/submit`（走 `plazaApi.ts` 现有 API 基址与超时机制，`timeoutMs = 8000`）
  - Headers：
    - `Content-Type: application/x-ndjson`
    - `Content-Encoding: gzip`（压缩时附带）
    - `X-PRTS-Trace-Schema: 1`
    - `X-PRTS-Trace-Count: <N>`
    - `X-PRTS-Catalog: <catalogVersion>`
- **静默降级（零重试风暴）**：
  - `200` 或 `202`（含 `throttled` / `disabled`）视为本批结案并移出队列；
  - 网络错误或 `5xx` 仅增加尝试计数，每条最多重试 1 次（总计 2 次）后静默丢弃，绝不阻塞 UI 或弹错。

---

## 3. 云端独立 R2 桶与熔断接口契约（`02` 负责，`cloudflare/`）

### 3.1 独立 R2 绑定与硬熔断变量（`cloudflare/wrangler.toml`）
```toml
[[r2_buckets]]
binding = "AI_TRACES"
bucket_name = "prts-ai-traces"
```
在 `[vars]` 中新增独立配额（**与现有 `MEDIA` 桶和 `MAX_MONTHLY_R2_CLASS_A` 完全分离，绝不互相挤压**）：
- `MAX_DAILY_TRACE_BATCHES = "2000"`（约 10,000 局/天封顶）
- `MAX_MONTHLY_TRACE_CLASS_A = "80000"`（占 R2 免费 100 万次/月的 8%）
- `MAX_TRACE_BODY_BYTES = "393216"`（单批请求体硬上限 `384 KiB`）
- `MAX_TRACE_DECOMPRESSED_BYTES = "2097152"`（解压防炸弹硬上限 `2 MiB`）
- `MAX_TRACE_RECORDS_PER_BATCH = "10"`
- `MAX_DAILY_TRACE_BATCHES_PER_IP = "24"`

### 3.2 Worker 路由（`cloudflare/src/aiTraceRoutes.mjs` 挂入 `worker.mjs`）
1. **`POST /api/v1/ai-traces/submit`**（兼容 `/v1/ai-traces/submit`）：
   - **未绑桶优雅降级**：若 `!env.AI_TRACES`，返回 `202 { ok: true, accepted: 0, disabled: true }`（绝不 500，便于过渡期无痛兼容）。
   - **请求体积校验**：超 `MAX_TRACE_BODY_BYTES` 返回 `413`。
   - **IP 限流与日/月熔断**：校验 `EO_ORIGIN_SECRET` 后经 `hashClientIp(request, env)` 限流（复用现有计数机制，**轨迹正文零字节进 D1**）；超日/月/IP 限额返回 `202 { ok: true, accepted: 0, throttled: true }`。
   - **解压与防 Zip Bomb**：若带 `Content-Encoding: gzip`，用 `DecompressionStream('gzip')` 流式读取并强制截断检查 `<= MAX_TRACE_DECOMPRESSED_BYTES`；非法 gzip 返回 `400`。
   - **严格零 PII 白名单校验**：
     - NDJSON 行数 `1..MAX_TRACE_RECORDS_PER_BATCH`；
     - 每条必须含 `v === 1`、32 位 hex `traceId`、合法 `catalogVersion` / `playType` / `modeId`（拒绝 `mode_training_2` / `mode_solo_stage`）、`6 <= maxRound <= 15`、有效 `prepTrace`（`3..800` 帧）；
     - **顶层与嵌套对象严禁出现黑名单/白名单外键**（尤其严格拒收 `players` / `accounts` / `nickname` / `playerName` / `uid` / `ip` / `email`），任何非法键整批 `400 { ok: false, error: 'invalid_schema' }` 拒绝。
   - **写入 R2**：将校验通过的规范化 NDJSON 经 `CompressionStream('gzip')` 重新压缩，写入 `env.AI_TRACES.put('v1/<catalog>/<YYYY-MM-DD>/<HH>-<uuid>.ndjson.gz', bytes, { httpMetadata: { contentType: 'application/x-ndjson', contentEncoding: 'gzip' }, customMetadata: { count, catalog, dayUtc } })`，返回 `200 { ok: true, accepted: validCount, batchKey }`（`Cache-Control: private, no-store`）。
2. **超管离线拉取接口（供训练机脚本按天同步）**：
   - 沿用现有超管鉴权（`ADMIN_TOKEN` / 管理员 session），未鉴权直接 `401/403`：
   - `GET /api/v1/ai-traces/list?day=YYYY-MM-DD&catalog=seq1&cursor=...` → 列出当日 R2 对象列表与字节统计；
   - `GET /api/v1/ai-traces/object?key=v1/...` → 校验前缀 `v1/` 后流式返回对应 `.ndjson.gz`。

### 3.3 给 `05｜发布总闸` 的线上一次性前置步骤（由 `02` 写入待部署单）
1. `npx wrangler r2 bucket create prts-ai-traces`
2. 为 `prts-ai-traces` 配置 **30 天对象自动过期（Lifecycle Expiration）**，确保云端永远只存最近 30 天滚动窗口、零爆桶风险；
3. `npx wrangler deploy` 发布 `prts-stronghold-api` 并实测验证 `POST /api/v1/ai-traces/submit`（合规包 200 入桶、带 `players` 非法包 400 拦截）。

---

## 4. 并行分工与验收门禁

- **`01｜总控 & 四端客户端`（独占 `electron/`、`android/`、`src/desktop|mobile|shared|components/`、`products/`、`scripts/`、`tests/`、`dist/`）**：
  1. 在 Python `stats.py` 与 Android `BattleCaptureState.java` 实现 `prep_trace` 同构采集 + 补单测；
  2. 在 `src/desktop/aiTraceReporter.ts` 与 `src/shared/plazaApi.ts` 实现零 PII 脱敏构造、分层采样、5 局 gzip 攒批上传与设置页透明文案 + 补单测（桌面端与安卓端共用，Lite 与 Full 同步支持）；
  3. 跑通五层全量 `npm test` + 重建双端 Python Worker + **重打 `v3.2.5` 四端原生全包**（同步含 `1e25b8b` 满血方案 H 闪屏），提交推送 `origin/main` 并更新 `05` 待放量清单（严禁 `git add -A`）。
- **`02｜网页广场 & 云端服务`（独占 `cloudflare/`、`src/plaza/`、`dist-plaza/`）**：
  1. 新增 `cloudflare/src/aiTraceRoutes.mjs`、接入 `worker.mjs` 与 `wrangler.toml` `AI_TRACES` 绑定；
  2. 补齐 `cloudflare/worker.test.mjs` 全量用例（gzip/明文、零 PII 拒收、未绑桶 202 降级、超体积 413、Zip Bomb 截断、日/IP 熔断 202、超管拉取鉴权）；
  3. 跑通 `cloudflare` 测试并按白名单精准提交推送 `origin/main`，向 `05` 登记待部署单（含建桶 + 30 天生命周期指令，**严禁擅自 `wrangler deploy`**）。
