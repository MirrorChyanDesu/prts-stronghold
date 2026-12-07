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

## 3. 五线常驻分工与上下班换机手册

本仓库在 T3 Code 常驻置顶 **5 条独立专线**（本机线程映射保存在仓外忽略文件 `work/t3-threads.local.json`，双机状态通过本文件 §4 五线看板自动同步，任何专线严禁 `git add -A`）：
- **`01｜总控 & 四端客户端`**：Windows / Android × Full / Lite 四端开发、原生底壳打包与上下班全线总调度（独占 `electron/`、`android/`、`products/`、`scripts/`、`src/desktop|mobile|telemetry|shared|components/` 与 `dist/`；**功能测试入 `main` 后不直接推热更，统一向 `05` 投递待推单**）。
- **`02｜网页广场 & 云端服务`**：`plaza.prts325.top` 页面、留言板前端与 Cloudflare Worker / D1 接口维护（限定 `src/plaza/`、`vite.plaza.config.ts`、`cloudflare/` 与独立 `dist-plaza/`；**构建验证入 `main` 后不直接 `wrangler deploy`，统一向 `05` 投递待部署单**）。
- **`03｜阵容采编 & 图鉴运营`**：森空岛 / NGA / 多渠道新阵采集、去重、15 回合补全与**本专线直推生产 D1 立即生效**（免进 `05` 排队，临时脚本与 SQL 走 `work/` 零源码污染，与代码线 100% 安全并发）。
- **`04｜用户工单 & 社区反馈`**：后台工单（`tickets`）与留言板（`board_posts`）巡检、断连分诊；**纯答疑/排障私密工单由本专线直推结单**，**依赖新版本上线的工单结单与全站更新公告统一挂入 `05` 随发版同步推**（只读源码，实锤代码 Bug 输出诊断单转交 `01`/`02`）。
- **`05｜发布总闸 & 集中推送`**：唯一对外发版审批台——接收 `01`/`02`/`04` 投递的待推项，汇总展示《📦 待集中推送看板》（区分 `[前端热更可发 3.0.1]` 与 `[涉原生底壳·仅 3.1.2 测试]` 并预拟合规 `notes`），**未获用户本人在 `05` 明确拍板严禁推送**；开推前必核 `git status` 干净门禁（主目录有他线未提交改动时走临时 `git worktree` 隔离构建），一站式合并执行双源热更（OSS + KV）、网页/Worker 部署与关联工单结单/公告。

### 3.1 快捷口令「上班」（在 `01｜总控` 触发）

1. **安全同步远端**：执行 `git fetch origin && git status --short`。若工作区干净，直接 `git pull --ff-only origin main`；若有未提交改动或并发施工先汇报现状不强覆盖。
2. **重读最新规则与五线自检**：在 `git pull` 后**必须重读**最新 [AGENTS.md](../AGENTS.md)、`.agents/skills/`、下方 §4 快照与 `git log -n 10 --oneline`；核对本机 `work/t3-threads.local.json` 与 `t3_thread_list`——若换机后本机尚未建齐 `02~05` 专线则自动补建置顶，若规则或跨线基线发生实质更新则经 `t3_thread_send(freshContext: true)` 刷新对应子专线记忆。
3. **本机条件核对**：若 `package-lock.json` 有变动先跑 `npm install`；按需核对仓外 `work/secrets/`（`hot-update-ed25519.pem`、`aliyun-oss.json`、`cloudflare-admin-token.txt` 等，不入 Git）。
4. **输出接续简报**：用 **≤ 5 行**汇报最新 commit、五线实时基线（含 `05` 待推池）与待办，等用户拍板派活。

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

1. **全线巡检与防误提交**：调用 `t3_thread_list` + `t3_thread_read` 收拢 `02~05` 自上次上班以来的最新成果与待推队列，确认无运行中的子代理/后台任务或专线；检查 `git status --short`，按白名单精准 `git add`（**严禁盲目 `git add -A`**）。
2. **三端验证与待推池核对**：有源码改动时统一跑完 `npm test` + 三端构建（`build:telemetry → build:plaza → build`，`dist/` 留 `stronghold`）；若用户未指示立即发版，将尚未推线上的提交完整保留在 §4 `⑤ 05｜发布总闸（待推批次池）` 供换机后一键续推。
3. **覆写精简 §4 五线快照（严格 ≤ 60 行）**：直接**覆写**下方 §4，按五条专线汇总最新实时态、待推批次池、近两日核心改动与下一步，**禁止无限堆叠历史流水账**。
4. **提交推送与收工单**：提交推送至 `origin/main`（不打 tag、不发 Release），返回最新 commit hash、3 行交接摘要及 1 行轻提醒。

---

## 4. 当前状态快照（五线分区看板 · 滚动覆写）

- **最后更新**：2026-12-07 13:47（升级五条常驻置顶专线架构，新增 **`05｜发布总闸 & 集中推送`** 统一收口客户端双源热更、网页部署与版本联动工单/公告）
- **同步基线与测试结果**：`origin/main` 实时同步（最新业务源码 `c5e2180`）；`npm test` 全绿（`tsc --noEmit` + TS `333/333` + Node `176/176` + Python `83/83` + Android Java `9/9`）+ 三端构建通过（`dist/` 留 `stronghold`）
- **五条常驻专线生产实时态**：
  - **① `01｜总控 & 四端客户端`（阿里云 OSS `prts-stronghold-hot` + Cloudflare KV `stable` 双源现网基线）**：
    - `stronghold/win`：`3.0.0` → `3.0.0-p9` ｜ `3.0.1` → **`3.0.1-p3`**（`hot-301-p3-w`）｜ `3.1.2` → **`3.1.2-p15`**（`hot-312-p15-w`）
    - `stronghold/android`：`3.0.0` → `3.0.0-p7` ｜ `3.0.1` → **`3.0.1-p3`**（`hot-301-p3-a`）
    - `telemetry/win`：`3.0.0` → `3.0.0-p7` ｜ `3.0.1` → **`3.0.1-p3`**（`hot-301-p3-lite-w`）｜ `3.1.2` → **`3.1.2-p14`**（`hot-312-p14-lite-w`）
    - `telemetry/android`：`3.0.0` → `3.0.0-p6` ｜ `3.0.1` → **`3.0.1-p3`**（`hot-301-p3-lite-a`）
    - *待发正式底壳原生积压（仅 `3.1.2` 测试壳生效）*：PC 商店精准描框悬浮层、全自动禁选 OCR 零按键轮询、热更槽覆盖 `covenant_ocr_calibration.json`、托盘最小化提示与 Python 首领分阶段遥测。
  - **② `02｜网页广场 & 云端服务`**：腾讯云 EdgeOne 主通道（`zone-3y5o21bm0ljp` · 5 GB/天封顶）；`prts-stronghold-api` Version `61b18e03`；`https://plaza.prts325.top` Version **`d42b8af8-6f6b-4f78-9843-4a1020c4d66e`**。
  - **③ `03｜阵容采编 & 图鉴运营`（直推豁免）**：生产 D1（`prts-stronghold-db`）活跃「序列 I」官方阵容已扩充精修至 **68 套** + 7 套社区阵容（历史归档「序列 0」40 套独立隔离）。
  - **④ `04｜用户工单 & 社区反馈`（纯答疑直推 / 版本联动进 `05`）**：工单 `tk-cbb2d0d8adf7` 已 `resolved`，当前生产库未结工单为 **`0` 条**。
  - **⑤ `05｜发布总闸 & 集中推送`（待推批次池 · 待用户在 `05` 拍板）**：
    - `[客户端 Full · 前端热更可发 3.0.1]`：`c5e2180` 战术电台 2.0 双页签升级（已推 `3.1.2-p15` 测试通道，待验收后合并放量 `3.0.1`）；
    - `[全端客户端 + 网页广场 · 入队中]`：`02` 专线正在收尾全端 `MiSans VF` 字重轴曲线校准与防伪粗体修复，提交入 `main` 后自动投递至 `05` 待推看板。
- **近期核心改动（12-06 ~ 12-07）**：
  - `556c2c3` → `82157c4`：全端切换 `MiSansVF` 56 子集分片字体，完成 6 轮独立真机离屏盲测与 174 项缺陷清零（见 [MORNING_BLIND_QA_REPORT.md](MORNING_BLIND_QA_REPORT.md)）。
  - `891e2fb` + `0b67641`：全端物理隔离序列 I / 序列 0 并校准 `V3_1_1` 18 项转职合成资料（已随 `3.0.1-p3` 与广场放量）；完成第 6 轮复盘瘦身专场。
  - `c5e2180`：升级「05 趣味工具 · 战术电台」双页签架构（`01 阶段底曲` 新增 `E1` 本方阵亡单次退场曲 + `E2` 他席淘汰 25% 闪避压音提示音；`02 干员专属处决曲` 支持宏观总开关、Boss 榜一 6s/10s/15s 稳居防抖与「① Boss 榜一 / ② 升精锐 / ③ 上阵」三槽位独立配置，纯抓包遥测零 OCR 开销），已推 `3.1.2-p15` 测试热更待实局验证。
  - `134cd37` + `b153fac`：补齐 Lite 双端 `3.0.1-p3` 公开热更；升级 `Carbon` / `Neon` 双模调度规范并建立 T3 Code 四条常驻置顶专线与上下班全线协同机制。
- **未完成项 / 下一步待办**：
  1. **测试验证与各专线待命**：在 `3.1.2` 测试壳验证 `3.1.2-p15` 战术电台 2.0 实局表现（公司电脑如需本地编译 `3.1.2` 便携 EXE，按需执行一次 `build-windows-worker.ps1` + `build-windows.ps1 -Version 3.1.2`）；`03｜阵容采编` 可按需拉取 `12-04` 之后的森空岛新增优质阵容。
  2. **周期与账户维护**：EdgeOne 个人版 **`2027-01-03`** 到期前续费；待 **`2027-01-30`** 转入国内办理 `prts325.top` ICP 备案；顺手结清阿里云深圳旧桶 `¥ -0.01` 历史欠费；`self-retrospective` 当前 `iteration_count = 6`（下次瘦身专场为 `12`）。
