# PRTS Stronghold 跨设备通用接续文档（HANDOFF）

本文件随 `origin/main` 自动同步，用于家里电脑 ↔ 常用电脑之间零摩擦接续开发。  
**换机开干**直接说 **「上班」**；**准备收工/换机**直接说 **「下班」**（详见 §3）。

---

## 1. 仓库与协作约定

- **远程仓库**：`https://github.com/Tenkinoko-Hen/prts-stronghold.git`（唯一开发主线 `main`，不建长期平行分支或子模块）
- **规则与技能单一真相源**：跨机通用铁律与 SOP 技能集中在 [AGENTS.md](../AGENTS.md) 与 `.agents/skills/`（`prts-kv-hotupdate`、`skland-import`、`self-retrospective`），随 `origin/main` 双机自动同步；本机全局 `GEMINI.md` 仅允许存放单机专属模型/算力调度覆盖规则（不入 Git，互不污染）。
- **严禁提交**：`dist/`、`dist-plaza/`、`work/`、`release/`、`.exe`、`.apk`、任何签名密钥（`.jks`/`.p12`/`.pfx`/`.clixml`）、真实对局战报 JSON、玩家名、原始抓包，以及本机临时未跟踪工具（如 `docs/Npcap残留清理修复.bat`）。
- **禁止未经授权执行**：`git tag`、GitHub Release、`git push --force`。

---

## 2. 当前架构基线（请勿回退）

1. **单主线三端产物**：
   - **完整版（`products/stronghold/`）**：`PRTS Stronghold`（`com.prts.stronghold` / `com.prts.stronghold.mobile`），PC 5 域桌面终端 + 悬浮窗 + MuMu 贴边抽屉 + 无线副屏；Android Full 随行版（免 Root，严格不含阵容工坊与趣味工具）。
   - **纯净版（`products/telemetry/`）**：`PRTS Stronghold Lite · 卫戍战报仪`（`com.stronghold.telemetry`），仅保留战报与实时态势，剥离攻略与桌面盟约 OCR。
   - **公网网页广场（`src/plaza/` → `dist-plaza/`）**：托管于 Cloudflare Workers Static Assets（`prts-stronghold-plaza` → `https://plaza.prts325.top`），含首页、阵容广场、在线配阵、免登录卫戍图鉴与 `05 留言板`（`/board` 共创讨论/建议投票/Bug 看板/私密工单）。
   - 共享源码统一经 `src/brand/productBrand.ts` 读取品牌，禁止硬编码单一产品名；全端软件与网页广场统一支持四套终端主题切换（「卫戍协议终端」「乌萨斯齐心团」「"全能的"可露希尔」「工业黑金」）。
2. **采集与原生底座**：
   - PC 端采用纯标准库 Python `PRTS-Worker`（`electron/prts_battle_core/*`）+ Windows 原生 OCR 禁选兜底 + 零注入算力采样 + Npcap 检测安装，默认管理员启动。
3. **云端线上架构（零扣费熔断已生效）**：
   - **API / 媒体 / 热更 Worker（`prts-stronghold-api`）**：主域 `https://api.prts325.top` & `https://cdn.prts325.top`（`.ggff.net` 仅作存量 `v3.0.0` 旧壳兼容回退）。
   - **D1 数据库（`prts-stronghold-db`）**：migrations `0001..0005`（`releases` / 账号 / 广场阵容 / 评论 / 短分享码 / 工单 / 共创留言板），支持 `SUPER_ADMIN_EMAILS=qingshihen@gmail.com` 超管权限。
   - **存储与发信**：KV `PATCHES` 私密托管热更包；R2 `prts-stronghold-media` 启用 `8.0 GB` / 月写 20 万 / 月读 150 万硬熔断 + D1 防穿透；阿里云华东 1 DirectMail `mail.prts325.top`（`noreply@mail.prts325.top`）启用日限 180 / 累计 1,900 硬熔断；安装包分流夸克网盘（`https://pan.quark.cn/s/ef6c74639c03`）。

---

## 3. 六线常驻分工与上下班换机手册

本仓库在 T3 Code 常驻置顶 **6 条独立专线**（本机线程映射保存在仓外忽略文件 `work/t3-threads.local.json`，双机状态通过本文件 §4 六线看板自动同步，任何专线严禁 `git add -A`）：
- **`01｜总控 & 四端客户端`**：Windows / Android × Full / Lite 四端开发、原生底壳打包与上下班全线总调度（独占 `electron/`、`android/`、`products/`、`scripts/`、`src/desktop|mobile|telemetry|shared|components/` 与 `dist/`；**功能测试入 `main` 后不直接推热更，统一向 `05` 投递待推单**）。
- **`02｜网页广场 & 云端服务`**：`plaza.prts325.top` 页面、留言板前端与 Cloudflare Worker / D1 接口维护（限定 `src/plaza/`、`vite.plaza.config.ts`、`cloudflare/` 与独立 `dist-plaza/`；**构建验证入 `main` 后不直接 `wrangler deploy`，统一向 `05` 投递待部署单**）。
- **`03｜阵容采编 & 图鉴运营`**：森空岛 / NGA / 多渠道新阵采集、去重、15 回合补全与**本专线直推生产 D1 立即生效**（免进 `05` 排队，临时脚本与 SQL 走 `work/` 零源码污染，与代码线 100% 安全并发）。
- **`04｜用户工单 & 社区反馈`**：后台工单（`tickets`）与留言板（`board_posts`）巡检、断连分诊；**纯答疑/排障私密工单由本专线直推结单**，**依赖新版本上线的工单结单与全站更新公告统一挂入 `05` 随发版同步推**（只读源码，实锤代码 Bug 输出诊断单转交 `01`/`02`）。
- **`05｜发布总闸 & 集中推送`**：唯一对外发版审批台——接收 `01`/`02`/`04` 投递的待推项，汇总展示《📦 待集中推送看板》（区分 `[前端热更可发 3.0.1]` 与 `[涉原生底壳·仅 3.1.2 测试]` 并预拟合规 `notes`），**未获用户本人在 `05` 明确拍板严禁推送**；开推前必核 `git status` 干净门禁（主目录有他线未提交改动时走临时 `git worktree` 隔离构建），一站式合并执行双源热更（OSS + KV）、网页/Worker 部署与关联工单结单/公告。
- **`06｜需求预演 & 产品想法`**：独立脑暴与交互原型沙盒——只读主仓源码，在仓外 `scratch/` 输出浏览器可打开的 HTML 原型验证手感（零源码污染），阶段结论归档至 `docs/*_DESIGN.md` 随 Git 双机同步，定型后拆解规格单移交 `01`/`02` 实装。

### 3.1 快捷口令「上班」（在 `01｜总控` 触发）

1. **安全同步远端**：执行 `git fetch origin && git status --short`。若工作区干净，直接 `git pull --ff-only origin main`；若有未提交改动或并发施工先汇报现状不强覆盖。
2. **重读最新规则与六线自动建齐**：在 `git pull` 后**必须重读**最新 [AGENTS.md](../AGENTS.md)、`.agents/skills/`、下方 §4 快照与 `git log -n 10 --oneline`；核对本机 `work/t3-threads.local.json` 与 `t3_thread_list`——自动将本总控对话重命名置顶为 `01｜总控 & 四端客户端`，若换机后本机尚未建齐 `02~06` 专线则自动补建并全部置顶（注入最新基线、目录白名单、`05` 待推池与 `06` 预演归档），若已有专线但规则或跨线基线发生更新则经 `t3_thread_send(freshContext: true)` 刷新对应子专线记忆。
3. **本机条件核对**：若 `package-lock.json` 有变动先跑 `npm install`；按需核对本机全局 `GEMINI.md` 双模调度配置与仓外 `work/secrets/`（`hot-update-ed25519.pem`、`aliyun-oss.json`、`cloudflare-admin-token.txt` 等，不入 Git）。
4. **输出接续简报**：用 **≤ 5 行**汇报最新 commit、六线实时基线（含 `05` 待推池与 `06` 预演进度）与待办，等用户拍板派活。

### 3.2 三端验证与构建（改动源码后必跑）

```powershell
npm test
npm run build:telemetry
npm run build:plaza
npm run build
```

> 末尾必须保留 `npm run build`，确保 `dist/` 停留在默认产品 `stronghold`。

### 3.3 本地原生底壳与网页广场部署命令（按需执行，安装包产物在 `release/` 不入 Git）

- **重建 Python 战报 Worker**（改 `electron/prts_battle_core/*` 或首次换机出包时，需 64 位 Python 3.12+）：
  ```powershell
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/build-windows-worker.ps1 -Product stronghold
  ```
- **打包 Windows 便携 EXE**（仅改前端/Electron 且 `work/windows-worker/runtime/PRTS-Worker/PRTS-Worker.exe` 已存在可加 `-SkipWebBuild`）：
  ```powershell
  $env:PRTS_WINDOWS_OUTPUT = 'release'
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/build-windows.ps1 -Product stronghold -Version 3.0.1
  ```
- **打包 Android APK**（签名密钥放各机本地不入 Git）：
  ```powershell
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/build-android.ps1 -Product stronghold -Version 3.0.1 -VersionCode 301
  ```
- **部署网页广场**（先执行 `npm run build:plaza`）：
  ```powershell
  Set-Location cloudflare; npx wrangler deploy -c wrangler.plaza.toml
  ```

### 3.4 快捷口令「下班」（在 `01｜总控` 触发）

1. **全线巡检与防误提交**：调用 `t3_thread_list` + `t3_thread_read` 收拢 `02~06` 自上次上班以来的最新成果、待推队列与需求预演结论（未完预演沉淀至 `docs/*_DESIGN.md`），确认无运行中的子代理/后台任务或专线；检查 `git status --short`，按白名单精准 `git add`（**严禁盲目 `git add -A`**）。
2. **三端验证与待推池核对**：有源码改动时统一跑完 `npm test` + 三端构建（`build:telemetry → build:plaza → build`，`dist/` 留 `stronghold`）；若用户未指示立即发版，将尚未推线上的提交完整保留在 §4 `⑤ 05｜发布总闸（待推批次池）` 供换机后一键续推。
3. **覆写精简 §4 六线快照（严格 ≤ 60 行）**：直接**覆写**下方 §4，按六条专线汇总最新实时态、待推批次池、需求预演进度、近两日核心改动与下一步，**禁止无限堆叠历史流水账**。
4. **提交推送与收工单**：提交推送至 `origin/main`（不打 tag、不发 Release），返回最新 commit hash、3 行交接摘要及 1 行轻提醒。

---

## 4. 当前状态快照（六线分区看板 · 滚动覆写）

- **最后更新**：2026-12-08 07:00（隔夜 12 轮纯 Gemini 4 全端混沌盲测与清零完工，终态源码基线 **`f0a409d`**；详报见 [MORNING_BLIND_QA_REPORT.md](MORNING_BLIND_QA_REPORT.md)；已双源直推 **`3.1.2-p28`（Full）/ `3.1.2-p26`（Lite）** 并过国内 EdgeOne 直连校验；公开端 `3.0.1` 与公网网页广场严格留待 `05` 拍板）
- **同步基线与测试结果**：`origin/main` 实时同步（`0` 超前/`0` 落后）；`$env:PRTS_REQUIRE_JAVA_TESTS='1'; npm test` + `cloudflare/worker.test.mjs` 共 **`665/665`** 全绿（`tsc --noEmit` + TS `354` + Node `189` + Python `83` + Android Java `9` + Worker `30`），三端构建通过且 `dist/` 停留在 `stronghold`
- **六条常驻专线生产实时态**：
  - **① `01｜总控 & 四端客户端`（阿里云 OSS `prts-stronghold-hot` + Cloudflare KV `stable` 双源现网基线）**：
    - `stronghold/win`：`3.0.0` → `3.0.0-p9` ｜ `3.0.1` → **`3.0.1-p4`**（`hot-301-p4-w`）｜ `3.1.2` → **`3.1.2-p28`**（`hot-312-p28-w`，`6,958,116 B`，已过 OSS/KV/EdgeOne 直连验包）
    - `stronghold/android`：`3.0.0` → `3.0.0-p7` ｜ `3.0.1` → **`3.0.1-p4`**（`hot-301-p4-a`）
    - `telemetry/win`：`3.0.0` → `3.0.0-p7` ｜ `3.0.1` → **`3.0.1-p4`**（`hot-301-p4-lite-w`）｜ `3.1.2` → **`3.1.2-p26`**（`hot-312-p26-lite-w`，`6,585,496 B`，已过 OSS/KV/EdgeOne 直连验包）
    - `telemetry/android`：`3.0.0` → `3.0.0-p6` ｜ `3.0.1` → **`3.0.1-p4`**（`hot-301-p4-lite-a`）
  - **② `02｜网页广场 & 云端服务`**：腾讯云 EdgeOne 主通道（`zone-3y5o21bm0ljp` · 5 GB/天封顶）；`prts-stronghold-api` Version **`9baaa3d2`**；`https://plaza.prts325.top` 线上仍为 **`964c98df`**（本夜切页 5.1× 提速与防错代码已入 `main` 待 `05` 统一部署）。
  - **③ `03｜阵容采编 & 图鉴运营`（直推豁免）**：生产 D1（`prts-stronghold-db`）活跃「序列 I」**76 套**（68 套 `@官方` + 8 套社区）+ 归档「序列 0」40 套物理隔离。
  - **④ `04｜用户工单 & 社区反馈`（纯答疑直推 / 版本联动进 `05`）**：当前生产库未结工单为 **`0` 条**。
  - **⑤ `05｜发布总闸 & 集中推送`（待推批次池 · 跨机保留待用户在 `05` 拍板）**：
    - `[网页广场可部署]`：`f7a8e09` + `6bd7480` + `c0194b7`..`b8d9349`（收藏防回弹 + 切页长帧 `18 → 0` 5.1× 提速 + 留言板/评论/畸形 URL/剪贴板容错，已合入 `main` 待 `wrangler deploy`）；
    - `[客户端 Full / Lite · 前端热更可发 3.0.1]`：`6bd7480`..`b8d9349` 全部纯 `src/` 修复（已由 `3.1.2-p28` / `3.1.2-p26` 与 12 轮盲测验收：收藏防回弹、禁选进度条、Boss 零伤 live/HTML/PNG 同源、DPS 均值避让、叠加层/弹窗/副屏/移动端/存储面板/HTTP 200 畸形 JSON 与损坏缓存全链路防御；`3.1.2` 专属能力保持门控，公开 `notes` 严禁提及未发底壳）；
    - `[涉原生底壳·仅 3.1.2 测试 · 需公司重编 3.1.2 EXE 生效]`：`860b3c4`..`f0a409d` 中 `electron/*.cjs` 主进程修复（HUD 悬浮窗消失 6 层根治、全模块冷态→热路径 `0` 同步 FS、`report-store` 异步迁移并发追平、`lan-sync` 换码清限流与 256 上限、全 IPC/监听 `dispose()` 100% 归零；需运行 `scripts/build-windows.ps1` 重打 `release/test-3.1.2/` EXE 生效）。
  - **⑥ `06｜需求预演 & 产品想法`**：[HUD_RIBBON_V2_DESIGN.md](HUD_RIBBON_V2_DESIGN.md) v9 已完成实装；本夜 HUD 2.0 响应式窄条防裁切、`'screen-saver'` 置顶防消失与混合 DPI 0px 漂移与该规格 **100% 兼容增强无冲突**，沙盒空闲待接新议题。
- **隔夜核心进展（12-08 01:53 ~ 07:00）**：
  - **HUD 悬浮窗消失 P0 根治（`860b3c4`）**：真机双屏异 DPI（`1.25× ↔ 2.0×`）连点/跨屏迁移/隐身恢复/崩溃熔断 10 轮实测 **`0 px` 漂移**、`dispose()` IPC `16 → 0`。
  - **12 轮纯 Gemini 4 全端盲测清零（`c0194b7`..`f0a409d`）**：36/36 子代理 0% Claude 调用，R10→R11→R12 达成 **`0 P0 / 0 P1 / 0 高优 P2`**（R12B/R12C 达 `0/0/0/0`），90s 浸泡主进程堆增 `0.00 MB`、四端 300 包洪峰 `0` 长帧 `DOM Delta = 0`。
- **下一步待办**：
  1. **公司换机一键续推**：打开 [MORNING_BLIND_QA_REPORT.md](MORNING_BLIND_QA_REPORT.md) 审阅 12 轮清零结果；按需在 `05` 拍板放量 `3.0.1-p5` 公开热更与网页广场部署，并在 `01` 重打 `3.1.2` 便携 EXE 实测主进程修复（纯前端修复已随 `3.1.2-p28`/`p26` 在现有测试壳直检生效）。
  2. **周期与账户维护**：EdgeOne 个人版 **`2027-01-03`** 到期前续费；待 **`2027-01-30`** 转入国内办理 `prts325.top` ICP 备案；结清阿里云深圳旧桶 `¥ -0.01` 欠费；`self-retrospective` 当前 `iteration_count = 7`（下次瘦身专场 `12`）。
