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
   - **公网网页广场（`src/plaza/` → `dist-plaza/`）**：托管于 Cloudflare Workers Static Assets（`prts-stronghold-plaza` → `https://plaza.prts325.top`），含首页、阵容广场、在线配阵、免登录卫戍图鉴、`05 留言板`（`/board` 共创讨论/建议投票/Bug 看板/私密工单）与 `06 环境周报`（`/meta`）。
   - 共享源码统一经 `src/brand/productBrand.ts` 读取品牌，禁止硬编码单一产品名；全端软件与网页广场统一支持四套终端主题切换（「卫戍协议终端」「乌萨斯齐心团」「"全能的"可露希尔」「工业黑金」）。
2. **采集与原生底座**：
   - PC 端采用纯标准库 Python `PRTS-Worker`（`electron/prts_battle_core/*`）+ Windows 原生 OCR 禁选兜底 + 零注入算力采样 + Npcap 检测安装，默认管理员启动。
3. **云端线上架构（零扣费熔断已生效）**：
   - **API / 媒体 / 热更 Worker（`prts-stronghold-api`）**：主域 `https://api.prts325.top` & `https://cdn.prts325.top`（`.ggff.net` 仅作存量 `v3.0.0` 旧壳兼容回退）。
   - **D1 数据库（`prts-stronghold-db`）**：migrations `0001..0006`（`releases` / 账号 / 广场阵容 / 评论 / 短分享码 / 工单 / 共创留言板 / 环境周报去重与按日预聚合），支持 `SUPER_ADMIN_EMAILS=qingshihen@gmail.com` 超管权限。
   - **存储与发信**：KV `PATCHES` 私密托管热更包；R2 `prts-stronghold-media` 启用 `8.0 GB` / 月写 20 万 / 月读 150 万硬熔断 + D1 防穿透；阿里云华东 1 DirectMail `mail.prts325.top`（`noreply@mail.prts325.top`）启用日限 180 / 累计 1,900 硬熔断；安装包分流夸克网盘（`https://pan.quark.cn/s/ef6c74639c03`）。

---

## 3. 七线常驻分工与上下班换机手册

本仓库在 T3 Code 常驻置顶 **7 条独立专线**（本机线程映射保存在仓外忽略文件 `work/t3-threads.local.json`，双机状态通过本文件 §4 七线看板自动同步，任何专线严禁 `git add -A`）：
- **`01｜总控 & 四端客户端`**：Windows / Android × Full / Lite 四端开发、原生底壳打包与上下班全线总调度（独占 `electron/`、`android/`、`products/`、`scripts/`、`src/desktop|mobile|telemetry|shared|components/` 与 `dist/`；**功能测试入 `main` 后不直接推热更，统一向 `05` 投递待推单**）。
- **`02｜网页广场 & 云端服务`**：`plaza.prts325.top` 页面、留言板前端与 Cloudflare Worker / D1 接口维护（限定 `src/plaza/`、`vite.plaza.config.ts`、`cloudflare/` 与独立 `dist-plaza/`；**构建验证入 `main` 后不直接 `wrangler deploy`，统一向 `05` 投递待部署单**）。
- **`03｜阵容采编 & 图鉴运营`**：森空岛 / 贴吧 / NGA 三源新阵自动精筛、去重、15 回合三阶段优化补全与**本专线直推生产 D1 立即生效**（用户在 `01` 或 `03` 直接发 **「确定」** 即触发免挑拣全自动精筛入库并回写 `prts-bjs4` 结案防重；免进 `05` 排队，临时脚本与 SQL 走 `work/` 零源码污染，与代码线 100% 安全并发）。
- **`04｜用户工单 & 社区反馈`**：后台工单（`tickets`）与留言板（`board_posts`）巡检、断连分诊；**纯答疑/排障私密工单由本专线直推结单**，**依赖新版本上线的工单结单与全站更新公告统一挂入 `05` 随发版同步推**（只读源码，实锤代码 Bug 输出诊断单转交 `01`/`02`）。
- **`05｜发布总闸 & 集中推送`**：唯一对外发版审批台——接收 `01`/`02`/`04` 投递的待推项，汇总展示《📦 待集中推送看板》（区分 `[前端热更可发 3.0.1]` 与 `[涉原生底壳·仅 3.1.2 测试]` 并预拟合规 `notes`），**未获用户本人在 `05` 明确拍板严禁推送**；开推前必核 `git status` 干净门禁（主目录有他线未提交改动时走临时 `git worktree` 隔离构建），一站式合并执行双源热更（OSS + KV）、网页/Worker 部署与关联工单结单/公告。
- **`06｜需求预演 & 产品想法`**：独立脑暴与交互原型沙盒——只读主仓源码，在仓外 `scratch/` 输出浏览器可打开的 HTML 原型验证手感（零源码污染），阶段结论归档至 `docs/*_DESIGN.md` 随 Git 双机同步，定型后拆解规格单移交 `01`/`02` 实装。
- **`07｜宣发视频 & 物料制作`**：抖音（`9:16` 竖屏 / `3:4` 主页安全区 `y=232..1662`）与 B 站/小红书（`16:9` 横屏）`60fps` 推荐/实操教程视频、双端封面、SRT 字幕与三平台零外链通用简介/置顶评论制作（沿用 `60.000fps` 原生实录 + OpenCV `float32` 亚像素重采样 + C² 弹簧阻尼运镜 + 180° 快门动态模糊 + Fitts 弧线光标 + 《Ens Inexorabile》人声频段挖槽闪避 + `1.08x` Fish Audio 曼波配音标准；只读主仓源码，渲染脚本与成品仅写仓外 `D:\download\prts-v*-promo-*`、`work/promo-*` 或忽略目录 `release/`，严禁将音视频或临时脚本入 Git）。

### 3.1 快捷口令「上班」（在 `01｜总控` 触发）

1. **安全同步远端**：执行 `git fetch origin && git status --short`。若工作区干净，直接 `git pull --ff-only origin main`；若有未提交改动或并发施工先汇报现状不强覆盖。
2. **重读最新规则与七线自动建齐**：在 `git pull` 后**必须重读**最新 [AGENTS.md](../AGENTS.md)、`.agents/skills/`、下方 §4 快照与 `git log -n 10 --oneline`；核对本机 `work/t3-threads.local.json` 与 `t3_thread_list`——自动将本总控对话重命名置顶为 `01｜总控 & 四端客户端`，若换机后本机尚未建齐 `02~07` 专线则自动补建并全部置顶（注入最新基线、目录白名单、`05` 待推池、`06` 预演归档与 `07` 60fps 宣发视频标准），若已有专线但规则或跨线基线发生更新则经 `t3_thread_send(freshContext: true)` 刷新对应子专线记忆。
3. **本机条件核对**：若 `package-lock.json` 有变动先跑 `npm install`；按需核对本机全局 `GEMINI.md` 双模调度配置与仓外 `work/secrets/`（`hot-update-ed25519.pem`、`aliyun-oss.json`、`cloudflare-admin-token.txt` 等，不入 Git）。
4. **输出接续简报**：用 **≤ 5 行**汇报最新 commit、七线实时基线（含 `05` 待推池、`06` 预演进度与 `07` 宣发物料状态）与待办，等用户拍板派活。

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

1. **全线巡检与防误提交**：调用 `t3_thread_list` + `t3_thread_read` 收拢 `02~07` 自上次上班以来的最新成果、待推队列、需求预演结论（未完预演沉淀至 `docs/*_DESIGN.md`）与宣发物料产出，确认无运行中的子代理/后台任务或专线；检查 `git status --short`，按白名单精准 `git add`（**严禁盲目 `git add -A`**）。
2. **三端验证与待推池核对**：有源码改动时统一跑完 `npm test` + 三端构建（`build:telemetry → build:plaza → build`，`dist/` 留 `stronghold`）；若用户未指示立即发版，将尚未推线上的提交完整保留在 §4 `⑤ 05｜发布总闸（待推批次池）` 供换机后一键续推。
3. **覆写精简 §4 七线快照（严格 ≤ 60 行）**：直接**覆写**下方 §4，按七条专线汇总最新实时态、待推批次池、需求预演进度、宣发物料状态、近两日核心改动与下一步，**禁止无限堆叠历史流水账**。
4. **提交推送与收工单**：提交推送至 `origin/main`（不打 tag、不发 Release），返回最新 commit hash、3 行交接摘要及 1 行轻提醒。

---

## 4. 当前状态快照（七线分区看板 · 滚动覆写）

- **最后更新**：2026-12-10 18:30（公司电脑下班交接 → 家里电脑接续；今日主线落盘至 `32c5eac`，已完成方案 B 线上发布、`3.1.2` 便携测试包重编与七线全量盘点）
- **同步基线与测试结果**：`origin/main @ 32c5eac`，工作区干净（`dist/` 停留 `stronghold`）；`npm run lint`、`test:ts`、`test:node`（209/209）、`test:py`（103/103）、`test:java`（9/9）全绿；公司本机 `release/test-3.1.2/PRTS-Stronghold-Full-3.1.2-Win64.exe` 已重编（`143,805,076 B`，SHA-256 `7a5e525a...`，内置 UI 基线 `3.1.2-p33`）
- **七条常驻专线生产实时态**：
  - **① `01｜总控 & 四端客户端`（阿里云 OSS `prts-stronghold-hot` + Cloudflare KV `stable` 双源现网基线）**：
    - `stronghold/win`：`3.0.0` → `3.0.0-p9` ｜ `3.0.1` → **`3.0.1-p7`**（`6,984,331 B`）｜ `3.1.2` → **`3.1.2-p33`**（`7,071,016 B`，SHA-256 `d0b12051...`；`32c5eac` 已提内置基线至 `p33`，下一测试补丁号 **`3.1.2-p34`**）
    - `stronghold/android`：`3.0.0` → `3.0.0-p7` ｜ `3.0.1` → **`3.0.1-p7`** ｜ `3.1.2` 测试包 `PRTS-Stronghold-3.1.2-Android.apk`
    - `telemetry/win`：`3.0.0` → `3.0.0-p7` ｜ `3.0.1` → **`3.0.1-p6`**（`6,602,237 B`）｜ `3.1.2` → **`3.1.2-p31`**（`6,799,349 B`，SHA-256 `aa7d1a4a...`，含 27 项 `assets/bonds/`；下一测试补丁号 **`3.1.2-p32`**）
    - `telemetry/android`：`3.0.0` → `3.0.0-p6` ｜ `3.0.1` → **`3.0.1-p6`** ｜ `3.1.2` 测试包 `卫戍战报仪-Android-3.1.2.apk`
  - **② `02｜网页广场 & 云端服务`**：EdgeOne 主通道（`5 GB/天` 封顶）；线上 `prts-stronghold-api` **`4d49dd71`**（已迁 D1 `0006_meta_telemetry.sql` 并上线 `/api/v1/meta/submit|summary`）；`plaza.prts325.top` **`8c1799fa`**（已上线 `/meta` 周报 + 四向激光开屏 + 图鉴首领 5 档正名）；新增待部署 **`f34874c`**（整页加载/F5 必完整播完 2.2s 开屏，移除跳过与误触中断）已交 `05`，空闲待命。
  - **③ `03｜阵容采编 & 图鉴运营`（直推豁免）**：生产 D1 活跃「序列 I」已达 **`95` 套**（`87` 官方 + `1` `Tenkinoko` + `7` 社区）+ 归档「序列 0」`40` 套；今日 7 条三源候选已全结案（`pending_count=0`，新增 2 套），并完成全部 `88` 套 / `1,320` 条逐回合指令去重消歧直推生效，空闲待命。
  - **④ `04｜用户工单 & 社区反馈`（纯答疑直推 / 版本联动进 `05`）**：生产库未结工单 `0` 条、留言板待审 `0` 条，空闲待命。
  - **⑤ `05｜发布总闸 & 集中推送`（⚠️ 公司电脑 `05` 新分支线程在途中 · 待推池跨机保留）**：
    - **`[⚠️ 正在执行·3.0.1 末次公开热更]`**：用户已拍板仅将 **项 2（`d256f1f` 匿名环境上报）+ 项 3（`e5f35aa..b8a4cb7` 2v2 首领归因与 5 轮 UI 收敛）** 移植回 `a952df0`（隔离 `work/wt-301-final`）作为 **`3.0.1` 最后一次热更新**（公告写“这是最后一次热更新，下个 3.2.5 版本即将推出敬请期待”），完整保留次世代第一波给 `3.2.5`；交接时刻公司机 `05` 正在执行只读侦察子代理，若离开前已完成推包将直达现网，否则回家后在 `05` 核验现网 `3.0.1` 清单是否已升至 `p8/p7` 并续推。
    - **`[02 网页广场待部署]`**：**`f34874c`**（`fix(plaza)` 开屏必完整播完），待在 `05` 拍板重打并 `wrangler deploy -c wrangler.plaza.toml`。
    - **`[01 测试热更待推 3.1.2]`**：**`32c5eac`**（战术电台 `02 关键事件提示音` 独立页签并默认关闭；按需推 `3.1.2-p34` Full / `3.1.2-p32` Lite）。
    - **`[未来 3.2.5 正式底壳储备]`**：全栈原生底壳能力（`eade2a2..004698a` + `5aec21b` Python/OCR/Java 正名 + `71b4be7` Windows 无白边四主题顶栏 / 本地 `career-ledger.json` IPC / 双端 `down 366` 广播解封 + 次世代第一波牌池预警/生涯档案与渐变底图/战术电台 2.0 + 后续第二波功能）。
  - **⑥ `06｜需求预演 & 产品想法`**：[HUD_RIBBON_V2_DESIGN.md](HUD_RIBBON_V2_DESIGN.md)、[PREP_READY_TRACKER_DESIGN.md](PREP_READY_TRACKER_DESIGN.md)、[R0_REMINDER_STACKS_DESIGN.md](R0_REMINDER_STACKS_DESIGN.md)、[NEXTGEN_ROADMAP_DESIGN.md](NEXTGEN_ROADMAP_DESIGN.md) 全部归档，`0` 未归档草稿，空闲待命。
  - **⑦ `07｜宣发视频 & 物料制作`**：60fps 渲染管线与物料标准就绪，零源码改动，空闲待命。
- **今日核心闭环（12-10）**：
  - `5aec21b` 全端官方模式/难度正名 → `bbd8a1b`/`f4e61b7`/`f34874c` 网页广场 `/meta` 环境周报与四向激光开屏 → `71b4be7` 次世代第一波 + 纪录墙干员/盟约渐变底图 + Windows 无白边四主题顶栏融合 → `d256f1f` 全四端匿名环境战报上报 → `7b15e36` 方案 B 线上发布（D1 `0006` + API `4d49dd71` + 广场 `8c1799fa` + `3.1.2-p33/p31`）→ `32c5eac` 关键事件提示音独立 `02` 页签默认关闭并重编本机 `3.1.2` Full EXE。
- **家里电脑「上班」接续待办**：
  1. **同步 & 核验 `05` 末次 `3.0.1` 热更结果**：`git pull` 后核对现网 `3.0.1` 清单是否已由公司机 `05` 推至 `p8/p7`（未完成则在家里 `05` 续推，并顺手拍板是否部署 `02` 的 `f34874c` 网页开屏更新）。
  2. **`3.1.2` 实局验收与 `3.2.5` 冲刺**：实局验收 `3.1.2` 次世代第一波、无白边主题顶栏、电台 `02` 独立提示音及 `/api/v1/meta/submit` 点亮 `plaza.prts325.top/meta`；随后决定直接封装 `3.2.5` 正式底壳，或按 [NEXTGEN_ROADMAP_DESIGN.md](NEXTGEN_ROADMAP_DESIGN.md) 继续实装第二波（OBS 直播透明组件等）。
  3. **周期运维提醒**：`prts-bjs4` 巡检/冷备正常；EdgeOne **`2027-01-03`** 前续费；**`2027-01-30`** 域名转回国内办 ICP 备案；`self-retrospective` `iteration_count = 7`（下次瘦身 `12`）。
