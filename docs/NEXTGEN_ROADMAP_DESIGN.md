# PRTS Stronghold · 六大次世代能力规划与分波实装设计规格

> 本文档由 `06｜需求预演 & 产品想法` 结合仓内源码侦察与交互预演（v2 定型版）归档，面向 `01｜总控 & 四端客户端` 与 `02｜网页广场 & 云端服务` 分三波实装落地。

---

## 0. 实装硬红线（全线必读 · 严禁违反）

1. **严禁照搬 HTML 预演原型（用户明确红线）**：
   - 仓外预演文件 `prts-nextgen-6in1-proto.html` **仅用于确认信息层级、显示结构、交互状态机与坐标泊位**；
   - **严禁直接拷贝原型的 CSS、DOM 结构、独立配色或模拟假数据**！
   - 实装必须 **100% 遵循主仓既有组件库、四套终端主题语义变量（`closure` / `protocol` / `ursus` / `endfield`）、`2px` 锐角 + `3px` 主题色左边框 + 顶底全宽齐平 + 桌面双列工业终端规范**，网页广场则严格对齐 `src/plaza/` 现行视觉体系。
2. **数据口径与既有规则 100% 同源**：
   - **官方游戏方式与难度命名**（以 `5aec21b` 后的 [battleReportData.ts](file:///D:/download/prts-stronghold-main-embed/src/desktop/battleReportData.ts) 与 [combatTelemetry.ts](file:///D:/download/prts-stronghold-main-embed/src/desktop/combatTelemetry.ts) 为唯一真源）：
     - 游戏方式：**`同盟模拟`**（4 人联机，`is_single = false`）与 **`独立模拟`**（单人，`is_single = true`）；
     - `同盟模拟` 难度：**`标准模拟`**（`mode_multi_funny`，最高 14 轮、无 R15）、**`险境模拟`**（`mode_multi_normal`，15 轮）、**`绝境模拟`**（`mode_multi_hard`，15 轮）、**`终极模拟`**（`mode_multi_abyss`，15 轮）；
     - `独立模拟` 难度：**`规程等级1`～`规程等级20`**（`mode_single_1..20`，1–4 最高 14 轮、5–20 最高 15 轮）、**`极速模拟`**（`mode_single_funny`，9 轮）；
     - 练习/非卫戍模式：**`入门协议`**（`mode_training_2`，4 轮教程，归入 `isSoloMode`）与 **`单人作战关卡`**（`mode_solo_stage`）在全服周报 `/meta` 与个人生涯卫戍统计中**一律自动剔除**。
   - **序列物理隔离**：所有新增榜单、账本、缓存与接口严格带 `catalogVersion`（默认仅展示当前活跃序列 `seq1`，历史序列 `seq0` 随全局序列开关物理隔离，绝不串池）。
   - **数值同源**：牌池余量、单刷/5 刷概率复用 [deckPoolMath.ts](file:///D:/download/prts-stronghold-main-embed/src/desktop/deckPoolMath.ts) 与 [stronghold_catalog.json](file:///D:/download/prts-stronghold-main-embed/electron/prts_battle_core/stronghold_catalog.json)；叠层曲线复用既有 `DpsAreaChart` / [prtsChartKit.ts](file:///D:/download/prts-stronghold-main-embed/src/desktop/prtsChartKit.ts)；HUD、实时面板、OBS 卡片与离线导出共用同一数值计算口径。
   - **产品线边界**：`products/stronghold/`（完整版）全量承接；`products/telemetry/`（纯净版 Lite）仅承接战报/实时态势类能力（生涯档案、牌池告警基于当前持有/对局、OBS 透明组件、电台非攻略事件），严禁引入攻略心愿单或配阵模块。
3. **零技术术语外露 & 发版保密红线**：
   - 面向玩家的全部 UI 文案、弹窗、角标中，**严禁出现内部实现或协议术语**（如 `E2EE 端到端加密 · 服务器零明文`、`D1 预聚合`、`WebAudio`、`down 366`、`2× HiDPI 导出引擎`、`纯前端`、`6dp/48dp` 等）。
   - 公开热更说明、网站公告与「首次启动更新公告弹窗」**严禁透露未发布测试底壳版本号或“需重装新底壳生效”预告**。

---

## 1. 三波推进路线与跨线分工总览

| 波次 | 包含模块 | 归属专线 | 依赖特征 |
|---|---|---|---|
| **第一波（立即启动）** | **⑥ 局内库空报警 & 追金概率** → **② 个人卫戍生涯档案 & 开黑车队默契榜** → **⑤ 战术电台 2.0 音效触发器** | `01｜总控 & 四端客户端` | 零云端依赖，⑥ 与 ⑤ 主体为纯前端热更，② 含轻量本机账本 |
| **第二波（传播增长）** | **③ OBS 透明直播双卡组件** + **① 全服匿名环境周报 `/meta` & 首启默认勾选弹窗** | `01`（OBS + 上报 + 首启弹窗）+ `02`（D1 + Worker + 网页 `/meta`） | 强社区传播与数据正循环；`02` 可在主仓零冲突并行准备云端与网页 |
| **第三波（联机护城河）** | **④ 四人开黑车队协同战情室** | `01`（客户端加解密 & 面板）+ `02`（独立 `SquadRelayRoom` DO） | 依赖独立 Durable Object 与高频限流压测 |

---

## 2. 第一波详细规格（`01｜总控 & 四端客户端`）

### 2.1 模块 ⑥：公共牌库「库空报警」& 局内追金概率微提示（第一波首优先）

- **既有资产复用（零重复造轮子）**：
  - 超几何单刷/5 刷/期望金币概率：直接复用 [src/desktop/deckPoolMath.ts](file:///D:/download/prts-stronghold-main-embed/src/desktop/deckPoolMath.ts)；
  - 共享池空池判定与队友持有分布：复用 [src/desktop/BattleReportDeckPool.tsx](file:///D:/download/prts-stronghold-main-embed/src/desktop/BattleReportDeckPool.tsx) 同源逻辑；
  - 商店描框副标挂载点：直接扩展 [src/desktop/shopTargetStore.ts](file:///D:/download/prts-stronghold-main-embed/src/desktop/shopTargetStore.ts)（现有 `余N` subtag）。
- **核心交互规则（已拍板）**：
  1. **牌池充裕时完全静默（严禁噪音）**：当心愿单/追金目标在公共牌库剩余充足（`remaining >= 2`）时，HUD 顶部丝带**不显示任何牌池健康标记**，保持零打扰。
  2. **仅在库空 / 告急时于备战期提醒**：
     - **库空（`remaining === 0`）**：HUD 丝带挂载危险态锐角标记（如 `✕ <干员名> 库空(0/5)`）；展开区/轻提示行展示 teammates 持有分布（来自 `deckPool` 真值）与「建议停 D」结论；
     - **牌池告急（`remaining === 1`）**：HUD 丝带挂载警告态锐角标记（如 `⚠ <干员名> 告急(余1/5 · X.X%)`），展开行补充单刷与 5 刷概率；
     - 进入战斗阶段或目标已合出精锐/移除心愿单后自动消退。
  3. **商店描框副标增强**：
     - 既有描框下方副标从 `余N` 升级为 `余N/M · X.X%`（`M` 取自解包 `pool_copies_by_tier`，`X.X%` 为当前商店等级与池余量的单刷命中率）；
     - 在描框设置中提供独立开关「副标显示单刷概率」（默认开启）。
  4. **多端同步**：同一 ViewModel 同步消费至 PC HUD、商店描框与无线副屏（`MobileSecondScreen.tsx`）；完整版读心愿单 + 追金差 1 张干员，纯净版 Lite 仅针对当前场上/备战席已有追金目标（2/3）触发。

### 2.2 模块 ②：个人卫戍生涯档案 & 开黑车队默契榜

- **入口定位（已拍板）**：
  - 挂载为既有战报域的子页签：**`单局战报 ｜ 生涯档案`**（桌面端 `BattleReports` 与安卓端战报视图统一结构），**不新增顶层导航 Tab**。
- **突破 100 局上限的轻量账本（`career-ledger.json`）**：
  - 保持 [electron/report-store.cjs](file:///D:/download/prts-stronghold-main-embed/electron/report-store.cjs) 原始完整战报文件上限 `MAX_STORED_REPORTS = 100` 不变（防止大容量 JSON 占满磁盘）；
  - 同目录新增追加式轻量生涯账本 `career-ledger.json`（每局仅 ~1.5 KB），每次完整战报落盘时同步 upsert（以对局去重键幂等更新），并在首次启用时自动扫描现有 `BattleReports/*.json` 一次性回填历史记录；
  - 账本单条字段（严守序列与官方口径）：`matchKey`、`endedAt`、`catalogVersion`（`seq1`/`seq0`）、`mode`（原始 `mode_id`）、`playType`（`ally`/`solo`）、`difficulty`（官方中文）、`maxRound`、`clearedR14`、`clearedR15`、`selfSeat`、`activatedBonds`（主盟约 + 最高叠层）、`bossDamageShare`、`peakUnit`（干员/单卡最高伤/峰值攻速与攻击）、`assistKills`、`assistEliteKills`、`teammates[]`（仅本机离线保存：队友名、是否胜场、互相兜底只数、首领削血、3等1 独等累计秒数）、`sourceReportId`（用于点击纪录墙跳回原战报，若原战报已被轮转淘汰则置灰禁用跳转）。
- **页面信息层级（遵循 PRTS 原生样式）**：
  1. **筛选栏**：自动跟随全局活跃序列（`seq1` 隔离），支持 `全部方式 / 同盟模拟 / 独立模拟` × 对应官方难度筛选；自动排除 `入门协议` 与 `单人作战关卡`。
  2. **4 枚核心 KPI 指标块**：有效统计局数、R14 / R15 通关率（`标准模拟` / `规程等级1–4` / `极速模拟` 自动隐藏 R15 口径）、场均首领削血（`独立模拟` 切换为单人通关均轮）、累计联防救场含高危精英（`独立模拟` 切换为零漏完美局数）。
  3. **个人纪录墙（双列工业卡片）**：最高单卡伤害、峰值面板（ATK/攻速）、最高盟约叠层、单局最多联防救场；若原战报仍存在本地，支持一键跳转该局战报详情。
  4. **底部双子视图切换**：
     - **开黑车队默契榜（同车 ≥ 3 局）**：按同车场次排序，展示同车胜率、帮你兜底只数、场均首领削血、累计 3等1 独等秒数（切到 `独立模拟` 时展示清晰单人提示空态）；
     - **个人体系胜率榜**：按玩家常用盟约体系统计场次、通关率、场均削血/耗时、场均漏怪。
  5. **一键导出「生涯名片长图」**：复用现有 2× HiDPI Canvas 导出管线、本地 `MiSansVF` 字体与当前 `data-theme`，确保零截断与合法署名（走 `productBrand`）。

### 2.3 模块 ⑤：战术电台 2.0：对局关键事件音效 / 语音触发器

- **入口与底座**：
  - 挂载于既有「趣味工具 → 战术电台」（[src/desktop/tacticalRadio.ts](file:///D:/download/prts-stronghold-main-embed/src/desktop/tacticalRadio.ts)），新增「关键事件提示音」分组，自定义音频文件复用现有 IndexedDB（`prts_tactical_radio_db`）与文件上限校验。
- **混音与防打扰机制**：
  - 独立 SFX 播放通道，与电台 BGM 并行播放互不中断；
  - 触发事件音效时自动触发 **BGM 平滑闪避（`-6dB` 持续 `1.5s` 后平滑恢复）**；
  - 内置触发冷却 CD（默认 `3s` / 同事件去重），防止高速 D 牌连续触发鬼畜；
  - 每条规则支持：独立勾选开关、内置默认轻提示音（无需用户预装素材即可用）、本地导入自定义 MP3/WAV/OGG 替换、点击「▶ 试听触发」实时测试混音与闪避效果。
- **6 条触发规则**：
  1. 商店刷出心愿单核心 / 差 1 张追金（完整版读心愿单 + 2/3 追金；纯净版读 2/3 追金）
  2. 备战倒计时剩 10s 本机未准备 / 进入 3等1 独等状态
  3. 本机合成金卡
  4. 首领战个人削血突破 50% / 80%
  5. 协防救场斩杀高危精英
  6. 队友合出全场首金 / 抢先升 6 本（依赖采集层解析 `down 366` 广播 `code=1/2`；未收到该事件时自然静默，UI 上不标注任何底壳版本差异）。

---

## 3. 第二波详细规格（`01` + `02` 协同）

### 3.1 模块 ③：OBS 直播间透明战报组件（`01` 独占）

- **本地数据源改造（[electron/lan-sync.cjs](file:///D:/download/prts-stronghold-main-embed/electron/lan-sync.cjs)）**：
  - 复用现有端口 `39527` 的本地 HTTP 服务，在桌面设置中新增「启用 OBS 本机透明源」开关（**默认关闭**）；
  - 开启后仅放行回环地址 `127.0.0.1` / `::1` 免 PIN 访问 `/obs` 页面与 `/api/v1/obs/state` 只读接口（非本机局域网访问仍强制校验既有动态 PIN，杜绝安全退化）。
- **精简聚焦双卡设计（已拍板：彻底取消底栏 `ticker` 与阵容条 `squad`）**：
  - **卡片 A · 阶段自适应战况卡**：
    - 默认随局内实时阶段自动切换显示：
      - `备战期` → 公共牌库心愿/核心余量（含库空/告急高亮与单刷%）；
      - `常规交战期` → 四席实时漏怪与联防兜底榜；
      - `R14/R15 首领期` → 四席实时 DPS 条与首领剩余血量%；
    - 控制台提供「随局自动切换」开关与手动锁定阶段预览（`备战·牌库` / `交战·漏兜` / `首领·DPS`）。
  - **卡片 B · 叠层走势 Area 卡**：
    - 复用主端既有双层半透明渐变 Area 图与防下冲曲线钳制；
    - 由主播在控制台从**当前本局已激活盟约列表**中**单选 1 个盟约**进行聚焦展示（总层数、永久/临时拆分、走势曲线）。
- **自由拖拽摆放与 OBS 链接模式**：
  - 桌面端 OBS 控制台提供 16:9 预览画布（支持一键切换模拟战场暗底 / 透明棋盘格底）；
  - 卡片 A 与卡片 B 各自具备**独立显隐勾选开关**，并可在画布内**自由拖拽定位**（附「复位坐标」按钮），相对画布宽高比持久化保存，确保 OBS 1080p/2K 场景下等比对齐；
  - 提供 3 种 OBS 浏览器源链接模式一键复制：`合屏画布（同步拖拽位置）`（`/obs?mode=canvas&...`）、`仅卡片 A 独立源`（`/obs?widget=stage&...`）、`仅卡片 B 独立源`（`/obs?widget=stacks&bond=...`）；
  - 卡片背景严走当前主题半透明玻璃态变量（`background: transparent` 透明页面底），右下角保留极轻量 `PRTS STRONGHOLD` 品牌角标。

### 3.2 模块 ①：全服匿名环境大数据周报 `/meta` + 首启默认勾选公告弹窗（`01` + `02`）

- **用户知情与默认勾选弹窗（`01` 负责）**：
  - 首次安装或升级至包含此能力的版本后，启动进入主界面时弹出「版本更新公告弹窗」：
    - 上半区：清晰列出本版本面向用户生效的更新亮点（**严禁泄露内部测试底壳号**）；
    - 下半区：默认勾选「参与全服匿名环境统计，共建网页广场真实通关率与热门配装榜」，明确告知仅在对局结束时上报脱敏对局摘要（不含玩家昵称、游戏账号、UID 或任何聊天内容，入门协议自动不上报），支持取消勾选或点击「暂不开启并进入」；
  - 客户端「设置」页同步提供常驻总开关，随时可一键关闭/重新开启。
- **脱敏上报协议与防重复（`01` 上报，`02` 接收入库）**：
  - 触发时机：单局结算落盘且用户开关开启，且 `mode` 非 `mode_training_2` / `mode_solo_stage`；
  - `POST /api/v1/meta/submit` 白名单 JSON（严格校验长度与类型，拒绝任何额外字段）：
    - `matchDedupeHash`：客户端基于 `stageSeed + mode + boss + catalogVersion`（同盟局四席共一致，独立模拟带本机随机盐）计算 SHA-256 截断 32 hex，确保同盟 4 人同局只聚合 1 次且无法反查玩家；
    - `seatDedupeHash`：带席位号哈希，用于个体干员/分队统计去重；
    - `catalogVersion`（如 `seq1`）、`playType`（`ally`/`solo`）、`modeId`、`maxRound`、`clearedR14`、`clearedR15`、`strategyBandId`、`primaryArchetype`（激活核心盟约组合 ID）、`coreOperators[]`（最多 6 名主力：干员 ID、技能号、模组类型、穿戴装备 ID 数组、首领伤占比）；
  - 网络异常静默放弃、不阻塞主流程、不循环重发。
- **云端零扫表聚合与熔断（`02` 负责）**：
  - 新增 `cloudflare/migrations/0006_meta_telemetry.sql`：
    - `meta_match_dedupe`（7 天滚动清理去重键）；
    - `meta_daily_rollup`（按 `day_utc + catalog_version + play_type + difficulty_bucket + dim_type + dim_key` 原子 `INSERT ... ON CONFLICT DO UPDATE` 累加样本数、R14 通关数、R15 通关数、削血总和/回合总和）；
  - 入库熔断：单日全局写入硬上限（如 `MAX_DAILY_META = 5000`）+ 单 IP 速率限制（校验 `EO_ORIGIN_SECRET` 后采信 `EO-Connecting-IP`）；
  - 查询接口：`GET /api/v1/meta/summary?season=seq1&playType=ally&difficulty=mode_multi_abyss&window=7d` 仅读 `meta_daily_rollup` 并返回 `Cache-Control: public, max-age=300, s-maxage=3600, stale-while-revalidate=7200`；样本 `< 30` 项返回 `lowSample: true`。
- **网页广场 `/meta` 页面（`02` 负责）**：
  - 接入 [src/plaza/PlazaApp.tsx](file:///D:/download/prts-stronghold-main-embed/src/plaza/PlazaApp.tsx) 顶部导航，沿用网页广场现有样式系统与四套主题变量；
  - 筛选结构：活跃序列标记（默认 `seq1`）+ `同盟模拟 / 独立模拟` + 对应官方难度按钮 + `体系胜率榜 / 六星出装榜 / 策略分队榜` 三视图；
  - **列表展示规则（已拍板）**：**不截断前 5 条**，按浏览器实际视口与真实聚合结果自适应展示全量榜单（低样本条目降权置底并标 `样本<30`），支持每行一键跳转既有「阵容广场」筛选对应体系攻略。

---

## 4. 第三波详细规格（`01` + `02` 协同）

### 4.1 模块 ④：四人开黑「车队协同战情室」

- **功能范围锁定（已拍板）**：
  - **包含**：
    1. **全队追金心愿单（公共牌池防撞车）**：汇总 4 名入房队友当前追金目标与进度（如 `2/3`），当 2 名及以上队友目标重合时醒目标红「双人撞目标」并显示当前公共牌池实时余量；
    2. **四席实时经济 / 峰值 / 叠层摘要卡片**：展示各席位当前主玩体系、剩余金币/免费刷/商店等级、最高峰值面板（核心干员 ATK/攻速）与主盟约叠层（永久 + 临时）。
  - **严禁包含**：不做「求留牌」按钮轰炸；不在面向用户的界面展示 `E2EE`、`零明文`、`Durable Object` 等底层技术标签。
- **架构与风控底座**：
  - **`02` 云端**：在 `cloudflare/src/` 新增独立 `SquadRelayRoom` Durable Object（不改动既有 1 对 2 只读 `CompanionRelayRoom`），仅转发密文二进制帧；严格硬限流：**单房最多 4 人、单帧上限 `4 KiB`、单连接推送节流 `≥ 1.5s`、全房闲置 `15 min` 自动销毁释放**；
  - **`01` 客户端**：房主一键创建 6 位房间码（前端自动生成会话密钥并随邀请码/短码派生本地加解密，服务器不接触明文）；进入对局自动低频同步自身心愿单、金币、峰值与叠层摘要；任一队友掉线或未开客户端时仅正常展示已在线成员，零报错、不干扰对局主链路。

---

## 5. 跨线文件白名单与验收门禁

### 5.1 文件边界（严禁越界互改）
- **`01｜总控 & 四端客户端` 白名单**：
  - `src/desktop/`、`src/mobile/`、`src/shared/`、`src/components/`、`electron/`、`android/`、`tests/`
- **`02｜网页广场 & 云端服务` 白名单**：
  - `cloudflare/migrations/0006_meta_telemetry.sql`、`cloudflare/src/`、`src/plaza/`、`vite.plaza.config.ts`

### 5.2 分波验收门禁
1. **单测与构建全绿**：每波提交前通过全量单测（TS + Node + Python / Worker 单测）与三端构建（`telemetry` / `plaza` / `stronghold`，`dist/` 停留 `stronghold`）。
2. **独立真窗盲测（强制执行）**：
   - 未注入原型草图预设的独立盲测子智能体，在**四套终端主题 × 三档字号（`std / lg / xl`）× 关键视口（`1440×900`、`1280×800`、`1024×700`、副屏 `390×844`）**跑真实渲染截屏检查；
   - 专项核验：
     - 与主端现行 PRTS 工业终端风格 100% 融合，无原型照搬残留；
     - 零内部技术术语与零未发布底壳版本号外露；
     - 官方游戏方式/难度命名与 `5aec21b` 100% 一致，且 `入门协议` 自动排除；
     - ⑥ 牌池充裕时丝带绝对静默；③ OBS 双卡拖拽复位、三模式 URL 与阶段自动切换无误；② 生涯账本跨 100 局不丢数据且序列物理隔离；① 首启弹窗默认勾选且设置开关双向生效。
3. **发版总闸纪律**：`01` 与 `02` 完成单测并提交推送 `origin/main` 后，严禁自行推送热更或执行 `wrangler deploy`，统一向 `05｜发布总闸 & 集中推送` 登记待推/待部署单。
