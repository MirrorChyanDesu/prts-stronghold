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

- **最后更新**：2026-12-10 08:17（家中电脑「下班」收工交接至公司电脑：全六端 5 轮真窗收敛优化 `004698a → b8a4cb7` 已完工并上线双源测试热更 **`3.1.2-p32`（Full）/ `3.1.2-p30`（Lite）**，公开端与现网网页广场保持未动；`02` 专线另在仓外 `scratch/` 产出网页广场 v3 三套自包含原型待试玩选型）
- **同步基线与测试结果**：`origin/main` 实时同步（`0` 超前/`0` 落后）；`npm test`（`tsc --noEmit` + TS 26 套/385 项 + Node 201 项 + Python 101 项 + Android Java 9 套/2243 项）全绿，三端构建（`telemetry` / `plaza` / `stronghold`）全过且 `dist/` 停留在 `stronghold`，后台无运行中任务或残留进程
- **七条常驻专线生产实时态**：
  - **① `01｜总控 & 四端客户端`（阿里云 OSS `prts-stronghold-hot` + Cloudflare KV `stable` 双源现网基线，OSS 静态签名清单兜底已上线）**：
    - `stronghold/win`：`3.0.0` → `3.0.0-p9` ｜ `3.0.1` → **`3.0.1-p7`**（`hot-301-p7-w`，`6,984,331 B`）｜ `3.1.2` → **`3.1.2-p32`**（`hot-312-p32-w`，`7,029,868 B`，SHA-256 `7bbee613...`，含 5 轮全六端视觉/字阶/动态 SVG/2v2 首领口径闭合/低屏简报与工坊预览/HUD 与副屏安全区收敛；下一测试补丁号 `3.1.2-p33`）
    - `stronghold/android`：`3.0.0` → `3.0.0-p7` ｜ `3.0.1` → **`3.0.1-p7`**（`hot-301-p7-a`，`6,984,331 B`）｜ `3.1.2` 测试包 `PRTS-Stronghold-3.1.2-Android.apk`
    - `telemetry/win`：`3.0.0` → `3.0.0-p7` ｜ `3.0.1` → **`3.0.1-p6`**（`hot-301-p6-lite-w`，`6,602,237 B`）｜ `3.1.2` → **`3.1.2-p30`**（`hot-312-p30-lite-w`，`6,648,610 B`，SHA-256 `d952a53c...`；下一测试补丁号 `3.1.2-p31`）
    - `telemetry/android`：`3.0.0` → `3.0.0-p6` ｜ `3.0.1` → **`3.0.1-p6`**（`hot-301-p6-lite-a`，`6,602,237 B`）｜ `3.1.2` 测试包 `卫戍战报仪-Android-3.1.2.apk`
  - **② `02｜网页广场 & 云端服务`**：腾讯云 EdgeOne 主通道（`zone-3y5o21bm0ljp` · 5 GB/天封顶）；现网 `prts-stronghold-api` Version **`9a319128`**；`https://plaza.prts325.top` Version **`7973f3a9`**（含 `/wiki` 17 位首领完整机制）。昨晚已完成网页广场改版 **v3 三套全内联单文件原型**（方案 A 极坐标空间 OS / 方案 B 滚动分镜×五刀片手风琴 / 方案 C 双轨变形台×`Ctrl+K`，含官方四主题实时切换与真实数据，存家中仓外 `J:\PRTS\scratch\arknights-web-prototypes\` 不入 Git，零源码改动，待试玩选型）。
  - **③ `03｜阵容采编 & 图鉴运营`（直推豁免）**：生产 D1（`prts-stronghold-db`）活跃「序列 I」已达 **`93` 套**（85 套 `@官方` + 8 套社区）+ 归档「序列 0」40 套物理隔离，空闲待命。
  - **④ `04｜用户工单 & 社区反馈`（纯答疑直推 / 版本联动进 `05`）**：当前生产库未结工单为 **`0` 条**，空闲待命。
  - **⑤ `05｜发布总闸 & 集中推送`（待推批次池 · 跨机保留待用户在 `05` 拍板）**：
    - **`[前端热更可发 3.0.1]`**：前期盟约减密/战报总览道中协防双卡上移/装备归属芯片 + 本轮全六端 5 轮收敛优化（`004698a..b8a4cb7` 全量 `src/` 渲染层：1:1 动态 SVG 视口 + 5 级 MiSans 字阶与全站 0 `<10px` 微字、2v2 首领本端 uplink 余量与 `#11+` 闭合四端导出一致、1024×700 大字跟打与工坊预览弹窗自适应、HUD 四席单行/描框按钮对齐、MuMu 抽屉零微字与右键召回触发、手机双端/无线副屏全向安全区与无桥降级；公开 `notes` 严守零剧透红线）；
    - **`[涉桌面底壳或安卓APK·仅 3.1.2 测试]`**：前期 `eade2a2 + cd25e5f` 全栈新能力（四席配装微缩沙盘/15 回合带证复刻工坊/R0 零 OCR 禁选/四态准备徽标/防呆微提醒/HUD 叠层曲线）+ 本轮 `004698a` 桌面 Electron 主进程 3 项稳固加固（`electron/hud-overlay.cjs` 屏幕工作区坐标钳制/`safeGpu` 尺寸/`WM_NCLBUTTONDBLCLK` 护栏/关闭态 `closingHudSenders`、`electron/mumu-layout.cjs` Win32 `-32000` 最小化哨兵拦截、`electron/main.cjs` `safeDisplayWorkArea` 与 `restore` 钩子；本轮无安卓原生 Java/APK 源码变更）；
    - **`[02 网页广场待 05 部署]`**：本轮未修改 `src/plaza/` 与 `cloudflare/`，共享样式/图表升级已过 `npm run build:plaza` 绿构建，待网页改版定型或下一波发布时由 `05` 一并部署。
  - **⑥ `06｜需求预演 & 产品想法`**：[HUD_RIBBON_V2_DESIGN.md](HUD_RIBBON_V2_DESIGN.md)、[PREP_READY_TRACKER_DESIGN.md](PREP_READY_TRACKER_DESIGN.md)、[R0_REMINDER_STACKS_DESIGN.md](R0_REMINDER_STACKS_DESIGN.md) 全部定型归档并实装完毕，`0` 未归档草稿，空闲待命。
  - **⑦ `07｜宣发视频 & 物料制作`**：60fps 渲染管线、`EP01~03` 物料与新底壳预热方案均已就绪，零源码污染待命。
- **近两日核心闭环（12-09 ~ 12-10 凌晨）**：
  - 全六端 5 轮三路独立 `gemini-4-neon` 离屏 Electron 45 盲测收敛优化（`004698a → b8a4cb7`）清零全站微字与全宽 SVG 失真、闭合 2v2 首领四端数值与低屏大字预览、加固主进程坐标钳制与副屏安全区，已双源上线 `3.1.2-p32` / `3.1.2-p30` 测试热更；`02` 专线完成网页广场 v3 三套内联交互原型预演。
- **公司电脑「上班」接续待办**：
  1. **一键接续**：到公司后在 `01` 发 **「上班」** 自动 `git pull --ff-only` 并刷新七线上下文；`3.1.2-p32 / p30` 渲染层改动可直接热更体验，若需同步验收 `004698a` 的 3 处 `electron/*.cjs` 主进程加固可按 §3.3 重打 `3.1.2` 桌面 EXE（安卓 APK 零底层改动无需重打）。
  2. **发版决策**：核验测试壳手感满意后，可在 `05` 拍板放量 `[前端热更可发 3.0.1]` 或待正式大版本合壳发布；网页广场 v3 原型文件存家中 `J:\PRTS\scratch\arknights-web-prototypes\`（不入 Git），回宿或同步后可继续选型定稿。
  3. **周期运维提醒**：`prts-bjs4` 自动巡检/冷备/三源早报正常；EdgeOne **`2027-01-03`** 到期前续费；**`2027-01-30`** 域名转回国内办 ICP 备案；`self-retrospective` `iteration_count = 7`（下次瘦身 `12`）。
