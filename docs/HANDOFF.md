# PRTS Stronghold 跨设备通用接续文档（HANDOFF）

本文件随 `origin/main` 自动同步，用于在多台电脑（如家里电脑 ↔ 公司/常用电脑）之间无缝切换继续开发。  
**换机开干时**先拉取最新代码并阅读本文件；**收工或换机前**更新底部「当前状态快照」并推送到 `origin/main`。

---

## 1. 仓库与协作约定

- **远程仓库**：`https://github.com/Tenkinoko-Hen/prts-stronghold.git`
- **唯一开发主线**：`main`（不新建长期平行分支，不重新引入 Git 子模块）
- **协作规范**：严格遵守仓库根目录 [AGENTS.md](../AGENTS.md)
  - 代码/文档改动并通过验证后，**自动提交并推送到 `origin/main`**（Conventional Commits + 中文摘要）。
  - **严禁提交**：`dist/`、`work/`、`release/`、`.exe`、`.apk`、任何签名密钥（`.jks` / `.p12` / `.pfx` / `.clixml`）、真实对局战报 JSON、玩家名、网络地址或原始抓包。
  - **禁止未经授权执行**：`git tag`、GitHub Release、`git push --force`。

---

## 2. 当前架构基线（请勿回退）

1. **单主线双产品架构**（品牌与配置集中在 `products/`）：
   - `products/stronghold/`（默认完整版）：`PRTS Stronghold`（`com.prts.stronghold` / `com.prts.stronghold.mobile`），含 5 域桌面终端（`01 战术跟打` · `02 阵容工坊` · `03 实时战报` · `04 战术资料` · `05 趣味工具`）+ Android 攻略随行版。
   - `products/telemetry/`（独立纯净版 · A 模式 · **PRTS Stronghold Lite**）：`PRTS Stronghold Lite · 卫戍战报仪`（`com.stronghold.telemetry`），纯 PC 轻量战报工具，彻底剥离攻略、Boss 路线图与手机副屏，仅保留干员头像/字体与实时战报核心（40px+34px 极简顶栏、`1180×740` 总览、`460px` 侧边栏贴边 + 窗口记忆、牌库「追踪我场上干员」与桌面悬浮窗）。
   - 共享源码禁止硬编码单一产品名，统一经 `src/brand/productBrand.ts`、`products/<id>/product.json` 或 Android 资源读取。
2. **Windows 桌面采集与启动**：
   - 已彻底移除桌面端 RapidOCR；统一为纯标准库 Python 抓包进程 `PRTS-Worker`（支持实时协议解析、开局 `1/3 确认本局信息` 画面 Windows 原生 OCR 禁选兜底 + TCP 双通道同步、四席编队/策略家/本数解析与 Boss 参战干员映射、零注入 `ReadProcessMemory` 双重逻辑帧守卫算力采样）。
   - 默认管理员提权启动（`requestedExecutionLevel: 'requireAdministrator'` + `portable.requestExecutionLevel: 'admin'`），并提供可选置顶鼠标点击穿透微缩遥测条（`Ctrl+Shift+F10`）与局域网无线副屏广播服务（`electron/hud-overlay.cjs`、`electron/lan-sync.cjs`）。
   - 支持缺失 Npcap 检测 + 一键拉起官方安装器 + 装完自动热切换 Npcap 驱动通道（`electron/npcap-installer.cjs`、`src/desktop/NpcapSetupBanner.tsx`）。
3. **Android 端定位（免 Root 全适配）**：
   - 100% 面向未 Root 普通安卓手机/平板：`OverlayService` 支持「角标球 ↔ 锁定点击穿透微缩战术条 ↔ 完整面板」三态切换；支持同一局域网配对连接 PC 端变身无线战术副屏与战报相册同步器，并内置纯手机结算文本快捷提取与实效秒伤/护甲折损推演器。
4. **桌面视觉与交互规范**：
   - 统一为**明日方舟 PRTS × 终末地工业风**（`#0B0C0E` / `#131519` / `#1B1E24` 底色，`#FFE600` 终末地黄，`#00E5FF` PRTS 青，`#FF3B30` 危机红，`2px` 锐角切角、`.prts-reticle`、`.hazard-stripe`）。
   - 注意 Tailwind v4 `@layer utilities` 优先级低于未分层 `src/desktop/desktop.css`：新增组件输入框/卡片内边距请在 `desktop.css` 用语义类控制，改动后务必在 `1440×900` 与 `1024×700` 两个视口复检无遮挡。

---

## 3. 换机操作手册

### 3.1 换机开干前（在新电脑 / 切回本机时执行）

```powershell
# 1. 拉取远端最新主线（确保工作区干净）
git fetch origin
git status --short
git pull --ff-only origin main

# 2. 查看最近提交，确认上一台设备收工点
git log -n 10 --oneline

# 3. 如依赖有更新，安装 Node 依赖并跑一次基线测试
npm install
npm test
```

> **首次在新电脑克隆仓库时**：
> ```powershell
> git clone https://github.com/Tenkinoko-Hen/prts-stronghold.git
> cd prts-stronghold
> npm install
> npm test
> ```

### 3.2 验证与双产品构建（每次改动源码后必跑）

```powershell
npm test
npm run build:telemetry
npm run build
```

> 注意：`npm run build:telemetry` 后必须再运行 `npm run build`，确保 `dist/` 停留在默认产品 `stronghold`。

### 3.3 本地打包命令（仅需出包测试时运行，产物输出到 `release/` 且不入库）

- **重建 Python 战报 Worker**（仅在首次换机出包，或修改了 `electron/battle-report*.py` / `electron/worker-requirements.txt` 时需要；需 64 位 Python 3.12+）：
  ```powershell
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/build-windows-worker.ps1 -Product stronghold
  ```
- **打包 Windows 便携 EXE**（如仅改前端/Electron 且 `work/windows-worker/runtime/PRTS-Worker/PRTS-Worker.exe` 已存在，可加 `-SkipWebBuild` 复用刚建好的 `dist/`）：
  ```powershell
  $env:PRTS_WINDOWS_OUTPUT = 'release'
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/build-windows.ps1 -Product stronghold -Version 1.4.21
  ```
- **打包 Android APK**（签名密钥保存在各机本地且不入 Git；若新电脑无本地密钥，可仅编 debug 包或自行拷贝本机 `.jks` 与密码文件）：
  ```powershell
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/build-android.ps1 -Product stronghold -Version 1.4.12 -VersionCode 11
  ```

### 3.4 换机收工前（离开当前电脑前执行）

1. 确认无仍在运行的子代理/后台任务，所有待修改项已完成审批收尾。
2. 跑完 `npm test` 以及双产品构建检查（`npm run build:telemetry` → `npm run build`，保证 `dist/` 停留在默认 `stronghold`）。
3. 更新下方「4. 当前状态快照」（今日改动、最新验证结果、未完成项/已知问题、下次接续第一步）。
4. 检查 `git status --short` 确认无构建产物/密钥/真实战报等禁提文件，提交并推送到 `origin/main`（不打 tag、不发 Release）。

> **快捷口令约定（T3 Code / Antigravity）**：
> - 说 **「下班」** 时，自动执行上述 3.4 完整收口与推送流程，并返回最新 commit hash 与 3 行交接摘要。
> - 说 **「上班」** 时，自动执行 `git pull --ff-only origin main`，核对最新 `git log -n 5 --oneline` 与 `docs/HANDOFF.md`，然后按 Neon 规划审批 + Hydrogen 执行流程接续开发。

---

## 4. 当前状态快照（每次里程碑更新）

- **最后更新**：2026-12-02 16:20（完成「可露希尔主题辐射全四端 + 手机端微缩角标/全阶段样式统一 + 热更弹窗瘦身与回退上一版本 + 全端默认显示线上 + `v3.0.0` 四端安装包 & `v3.1.0` 超级管理+测试端本地出包」：① **全端 UI 与功能辐射完成** — PC Full 模拟器抽屉、PC Lite（宽屏/460px 窄栏）、Android Full（严格不含阵容工坊与趣味工具）、Android Lite 全部同步可露希尔/默认双主题、统一系统菜单、截图+视频工单反馈与新版热更弹窗；② **手机端微缩角标与六阶段 HUD 视觉统一** — 修正方案卡等阶角标比例与头像即时加载、全量收敛手机端按钮/字体/表单/横屏悬浮窗/无线副屏为可露希尔主题并完成 6 阶段 Chrome CDP 实窗验证；③ **热更体验升级** — 弹窗瘦身至 `580px` 聚焦更新要点，PC（`electron/hot-update.cjs`）与 Android（`HotUpdateManager.java`）双端将「回退内置版本」升级为优先「回退上一版本」；④ **全端默认显示线上** — PC Full（`MetaCompsView`）与 Android Full（`MobileApp`）默认均展示 `序列 I` + `线上` 广场阵容（`9c42bbf`）；⑤ **本地完整构建 6 枚安装包** — `v3.0.0` 公开四端包 + `v3.1.0` 超级管理/自测双端包全部构建校验通过，APK 全数通过 v2/v3 签名验证）
- **同步基线提交**：`9c42bbf` + 本次 `HANDOFF` 提交（见 `git log -n 10 --oneline`）
- **最新验证结果**：
  - 全栈测试 **全绿（355/355）**：`tsc --noEmit` 通过 + 16 组 `tsx` 单测 `189/189` + Node `94/94`（含 `worker.test.mjs` 新增 `share_codes` 真实 SQLite 去重/解析/校验测试）+ Python `72/72`
  - 三端生产构建 `npm run build:telemetry` → `npm run build:plaza` → `npm run build` 全通过（`dist/` 停留在默认 `stronghold`）
  - 真窗 Chrome Headless + CDP 双视口（`1440×900` & `1024×700`）与线上实测全绿：默认进入 `序列 I` 空态引导、`序列 0` 切回、`全部/本地/线上/☆ 收藏` 严格单选互斥、线上短码 `PRTS#PHX8JRLZ` 实测导入成功、`阵容评论` 首次与二次切签均 0ms 秒开（底部留白 `2px`、底置输入栏 `34px`）、工坊模板弹窗仅显示 1 张 `默认模板` 卡与 `序列 I` 徽章，双视口零报错零溢出
  - **线上生产全链路验收通过**：
    - 后端 API：`https://api.arknightsprts.ggff.net`（`prts-stronghold-api` Version `2e250610-5e56-4c30-ab78-466be99a5d8a`，已迁入 D1 `0002_plaza_auth_comments.sql` + `0003_share_codes.sql` + **`0004_tickets.sql`**，`releases` 表 `2.2.0-p4`/`2.2.3-p4`/`2.4.0-p36` 100% 保留、`SUPER_ADMIN_EMAILS=qingshihen@gmail.com` 超管删阵/删评/工单收件箱与 R2 截图+MP4/WebM Range 流式播放全生效、已清理两套测试重复「默认模板」、R2 `prts-stronghold-media` 与 40 套官方公式完好）
    - 邮件发信：新购域名 `prts325.top` 托管于 Cloudflare 免费版，阿里云华东1 DirectMail `mail.prts325.top` 四项（DKIM/SPF/DMARC/MX）全绿验证通过，触发地址 `noreply@mail.prts325.top` 实测向真实 QQ 邮箱发送验证码返回 HTTP `200`；RAM 子账号 `prts-directmail` 仅绑定最小策略 `PRTSDirectMailSendOnly`（仅 `dm:SingleSendMail`）
    - 零扣费硬熔断：R2 存储 `8.0 GB` / 月写 `20 万` / 月回源读 `150 万` + D1 前置拦截随机 404（0 R2 读消耗）+ Cloudflare 1 年边缘缓存；阿里云发信按北京时间（UTC+8）日限 `180` + 累计免费池 `1,900` 硬顶
    - 公网网页广场：**`https://plaza.prts325.top`**（Cloudflare Workers Static Assets `prts-stronghold-plaza`，Version ID `95162b96-e222-4264-89b8-02d9654823b0`，默认启用「"全能的"可露希尔」卫戍终端主题并已完成 **国内手机流量专项性能瘦身**：① 网页端剔除 7.53 MB 自托管字体改走系统原生中文栈（省 7.53 MB）；② 构建期全量将 327 张静态 PNG 转 WebP（`avatars`/`boss-routes`/`battlefields`/`aistudio`/`strategies` `18.86 MB → 4.04 MB`，可露希尔立绘 `280 KB → 47 KB`，装备雪碧图 `555 KB → 173 KB`，整站静态包 `31.57 MB → 8.78 MB`）；③ 1.70 MB 主 JS 拆为多路 HTTP/2 永久缓存分包（主入口 `plaza-BAE_PiEG.js` 仅 48 KB gzip）+ 动态分包弱网自动重试与错误恢复 `lazyWithRetry` + 首页 1.8s 后台静默预热图鉴分包；④ 手机端 `/wiki` 渐进分批渲染（首屏 28 张干员卡 + 滚动自动追加）并关闭移动端 `backdrop-filter` 与全屏旋转轨道动画；实网校验 `/`、`plaza-C9b--yf4.css` (`text/css`)、`plaza-BAE_PiEG.js` (`text/javascript`)、`closure-chibi-uVC7fkxQ.webp` (`image/webp`, 47 KB) 与 `头像_砾.webp` (`image/webp`, 9.4 KB) 全返回 `200 OK`）
- **本轮新增里程碑（已全部合入 `origin/main`）**：
  -7. **桌面端 13 字超短分享码、全链路卡顿治理、评论紧凑布局、来源单选 + 序列 I/0 版本切换与单「默认模板」（本次提交）**：
     - 短分享码全链路（[schema.sql](../cloudflare/schema.sql)、[0003_share_codes.sql](../cloudflare/migrations/0003_share_codes.sql)、[plazaRoutes.mjs](../cloudflare/src/plazaRoutes.mjs)、[worker.mjs](../cloudflare/src/worker.mjs)、[plazaApi.ts](../src/shared/plazaApi.ts) & [lineupShareCode.ts](../src/shared/lineupShareCode.ts)）：新增 D1 `share_codes` 去重短码服务（`POST /v1/share-codes`、`GET /v1/share-codes/:code`），所有阵容联网统一生成 13 字 `PRTS#XXXXXXXX`（断网自动兜底 `PRTS1-` 且兼容历史码），并在 [DesktopCompGuide.tsx](../src/desktop/DesktopCompGuide.tsx) 顶栏补齐「分享码」复制入口。
     - 性能与评论重构（[CompCommentsPanel.tsx](../src/components/CompCommentsPanel.tsx)、[plazaWidgets.css](../src/components/plazaWidgets.css)、[desktop.css](../src/desktop/desktop.css)、[App.tsx](../src/App.tsx)、[PactEncyclopediaHub.tsx](../src/components/PactEncyclopediaHub.tsx)、[StorageManagerPanel.tsx](../src/desktop/StorageManagerPanel.tsx)、[TacticalBoard25D.tsx](../src/desktop/TacticalBoard25D.tsx)）：评论接入 60s SWR 缓存 + 120ms 后台预取 + `hidden` 保活与底置 34px 紧凑输入栏并撑满高度；顶层回调稳定化、`MetaCompsView`/`LineupWorkshopView` 重计算延迟与列表卡片 `React.memo`、百科同步切签高亮、存储检测结果缓存。
     - 来源单选 + 版本序列与默认模板（[seasonCatalog.ts](../src/data/seasonCatalog.ts)、[compFavorites.ts](../src/desktop/compFavorites.ts)、[lineupWorkshopModel.ts](../src/desktop/lineupWorkshopModel.ts)、[MetaCompsView.tsx](../src/components/MetaCompsView.tsx) & [LineupWorkshopView.tsx](../src/desktop/LineupWorkshopView.tsx)）：`seasonCatalog.seasonId` 升级为 `act3autochess-v3_1_1`（`序列 I`），历史 40 套归属 `序列 0`；来源筛选回归四选一单选并默认展示 `序列 I`；工坊新建/复刻仅显示 `序列 I` 阵容与唯一官方「默认模板」（原 `ursus-gravel-machine` 框架）。
  -6. **12.2 卫戍协议 `V3_1_1` 全端数据同步、4 新干员四件套闭环与网页广场线上刷新（本次提交 + `b052f6d`）**：
     - [sync-v311-season.mjs](../scripts/sync-v311-season.mjs) & [sync-assist-abilities.mjs](../scripts/sync-assist-abilities.mjs)：以 `ArknightsGameData 9a71210`（`Client 2.8.01` `V3_1_1`）为唯一官方真源全量同步 [pactEncyclopediaData.json](../src/data/pactEncyclopediaData.json)、[operatorReference.json](../src/data/operatorReference.json)、[stronghold_catalog.json](../electron/prts_battle_core/stronghold_catalog.json)（棋子 `0..311` / DIY `288..311` / 装置 `312..427`）与 [enemy_power.json](../electron/prts_battle_core/enemy_power.json)，保留 TypeScript 历史战报 `#286/#298` 修复兼容层不动。
     - 四新干员全链路闭环（[assistOperators.ts](../src/data/assistOperators.ts)、[prtsAvatars.ts](../src/data/prtsAvatars.ts)、[seasonCatalog.ts](../src/data/seasonCatalog.ts) & `public/assets/avatars/`）：新增 `诗怀雅`（III/炎）、`截云`（II/炎·精准）、`镜匠`（I/协防）及 6★ 自选外援 `莫菲丝`（VI/维多利亚），补齐 4 张 PNG 本地头像、离线 4/7/专三技能天赋、拼音俗称检索；保留退池干员 `矩`/`乌有` 头像与离线能力，确保既有 40 套阵容 100% 无断图；同步动态化 [PactEncyclopediaHub.tsx](../src/components/PactEncyclopediaHub.tsx) 版本文案与 [PlazaApp.tsx](../src/plaza/PlazaApp.tsx) 统计数字。
     - 桌面端热更 **`2.4.0-p21`** 已上线（`b052f6d`）；本次 `V3_1_1` 桌面热更 **`2.4.0-p22`**（需含 77 项增量静态资源：30 张头像 + 20 战场 + 27 盟约）待用户明确指令后再推。
  -5. **网页广场 V2 全站重构、游戏原版 27 枚盟约图标与夸克网盘分流（`3bba668`）**：
     - [StrongholdSvgIcons.tsx](../src/components/StrongholdSvgIcons.tsx) & `public/assets/bonds/*.png`：收录并校验全部 27 枚解包游戏原版透明 PNG 盟约图标，升级 `CovenantEmblemSvg` 默认走原版 CSS `mask-image` + `currentColor` 渲染；解除 [lineupWorkshop.css](../src/desktop/lineupWorkshop.css) 中 `.d-equip-sprite` / `.d-equip-icon` 仅限 `.w-shell` 的作用域限制并在 [plaza.css](../src/plaza/plaza.css) 兜底导入，修复全站装备图标渲染；[vite.plaza.config.ts](../vite.plaza.config.ts) 放行 `bonds` 与 `boss-routes` 资产目录并加固 HTML `no-store` 响应头。
     - [ClientDownloadDialog.tsx](../src/plaza/ClientDownloadDialog.tsx)：移除 `src/plaza/*` 内全部 GitHub Releases 下载链接，统一切换夸克网盘（`https://pan.quark.cn/s/ef6c74639c03`）并显著说明服务器带宽与负载分流原因及端内热更新特性。
     - [PlazaApp.tsx](../src/plaza/PlazaApp.tsx)、[WebCompCard.tsx](../src/plaza/WebCompCard.tsx)、[WebCompDetailView.tsx](../src/plaza/WebCompDetailView.tsx) & [WebLineupEditor.tsx](../src/plaza/WebLineupEditor.tsx)：顶栏升级为 `首页 · 阵容广场 · 在线配阵 · 卫戍图鉴`；首页改为左右双栏即时「开局禁选速查台」+ 全图鉴直达卡；广场新增 10 大核心体系原版图标快筛、上下文感知卡片（未 Ban 展示核心玩法与装备，勾选 Ban 后才切换适配评分条）；详情页改为宽屏纵向攻略流（局外避坑警示横幅、全阶段纵览 `新上阵`/`核心` 标识、图文出装、2.5D 站位与一图流、右侧常驻 R1–R15 节奏台、底部通栏评论）；配阵工坊重构为左画布 + 右侧 `干员库 209 / 装备库 70 / 实时卡片预览` 三页签资源坞，全套改用一键胶囊按钮（零原生 `<select>`），修复复刻弹窗右半留白 Bug；开放 `/wiki` 免登录查阅完整 [PactEncyclopediaHub.tsx](../src/components/PactEncyclopediaHub.tsx)。
  -4. **公网网页广场 `https://plaza.prts325.top` 上线（Step 4）**：
     - [vite.plaza.config.ts](../vite.plaza.config.ts)、[plaza.html](../plaza.html)、[PlazaApp.tsx](../src/plaza/PlazaApp.tsx)、[plaza.css](../src/plaza/plaza.css) & [wrangler.plaza.toml](../cloudflare/wrangler.plaza.toml)：独立构建 `dist-plaza/` 并托管至 Cloudflare Workers Static Assets 绑定 `plaza.prts325.top`；支持免登录浏览、本局 Ban 选模拟重排、`/comp/:id` 桌面/手机响应式逐回合跟打与实时评论、`/workshop` 电脑端浏览器在线工坊（手机端清晰提示）、`PRTS1-` 分享码互通与桌面客户端下载引导。
  -3. **桌面端完整接入社区广场、统一账号、实时评论与工坊一键发布（Step 3）**：
     - [plazaApi.ts](../src/shared/plazaApi.ts)、[plazaSyncStore.ts](../src/shared/plazaSyncStore.ts) & [plazaSyncStore.test.ts](../src/shared/plazaSyncStore.test.ts)：实现前后端共享社区 API 客户端、WebP `<= 300 KB` 客户端压缩上传、IndexedDB 增量同步缓存（`prts-stronghold-plaza-v1`，断网秒开、联机增量合并 `deletedIds`/`viewerVotes`）。
     - [PlazaAuthModal.tsx](../src/components/PlazaAuthModal.tsx)、[CompCommentsPanel.tsx](../src/components/CompCommentsPanel.tsx) & [plazaWidgets.css](../src/components/plazaWidgets.css)：实现邮箱+密码登录/注册（60s 倒计时验证码）/重置密码/改昵称弹窗，以及实时 `阵容评论` 面板（按赞排序、30 分钟冷却倒计时、一级回复、点赞/举报、有回复软删占位/无回复硬删）。
     - [App.tsx](../src/App.tsx)、[MetaCompsView.tsx](../src/components/MetaCompsView.tsx)、[DesktopCompGuide.tsx](../src/desktop/DesktopCompGuide.tsx) & [LineupWorkshopView.tsx](../src/desktop/LineupWorkshopView.tsx)：桌面顶栏新增社区账号入口、`01 战术跟打` 实时同步线上阵容与官方点赞/评论数并支持实时点赞/收藏/评论、`02 阵容工坊` 新增「发布到广场 / 更新线上 / 撤回线上发布」并自动将自定义参考图压缩上传至 R2（自动生成一图流保持本地直出零云存储消耗）。
  -2. **Cloudflare 社区广场、统一邮箱密码账号、R2 图床与 30 分钟冷却评论后端（Step 2 + 零扣费熔断加固）**：
     - [lineupValidator.mjs](../src/shared/lineupValidator.mjs) & [blockedWords.mjs](../src/shared/blockedWords.mjs)：抽离前后端同源纯 ESM `validLineup` 校验器与敏感违禁词过滤。
     - [schema.sql](../cloudflare/schema.sql)、[0002_plaza_auth_comments.sql](../cloudflare/migrations/0002_plaza_auth_comments.sql) & [wrangler.toml](../cloudflare/wrangler.toml)：在保留 `releases` 表不变前提下新增 `users` / `email_codes` / `sessions` / `comps` / `comp_votes` / `comp_comments` / `comment_votes` / `media_objects` / `rate_limits` 表与 `MEDIA` R2 桶绑定。
     - [mailer.mjs](../cloudflare/src/mailer.mjs)、[cryptoAuth.mjs](../cloudflare/src/cryptoAuth.mjs)、[plazaRoutes.mjs](../cloudflare/src/plazaRoutes.mjs) & [worker.mjs](../cloudflare/src/worker.mjs)：实装阿里云 DirectMail RPC 1.0 HMAC-SHA1 / Resend 双发信、Turnstile 校验、PBKDF2 密码哈希与 90 天滑动续期 Session、R2 300KB/sha256 去重与 8.5GB 容量熔断图床、`/v1/comps/sync` 增量同步、点赞/收藏/举报自动折叠、官方 40 套初始化接口、以及按赞排序/30 分钟发言回复统一冷却/有回复软删无回复硬删的评论区 API，并在 [worker.test.mjs](../cloudflare/worker.test.mjs) 通过真实 SQLite 测试。
  -1. **IndexedDB 图库扩容、清退 87 张旧参考原图、干员模组/升阶标记与 `PRTS1-` 分享码 + 来源多选排行（Step 1）**：
     - [lineupSchema.ts](../src/shared/lineupSchema.ts) & [lineupImageStore.ts](../src/desktop/lineupImageStore.ts)：抽离前后端同源 `validLineup` 并扩展 `module`（卸模组/X/Y/Δ）、`elite`（卡普通/需精锐）与云端元字段；新增 IndexedDB 图库 `prts-stronghold-media-v1` + 启动自动迁移 `migrateInlineLineupImages` 与旧静态路径清洗。
     - 全量清理 `public/assets/community/`、`public/assets/aegir-guide/` 及非地图用 `aistudio` 旧图，移除顶栏 `原图库 (87)`、`AegirReferenceGallery`、`CovenantEncyclopediaView` 与安卓端旧图入口，内置阵容与纯净 [ImageLightboxModal.tsx](../src/components/ImageLightboxModal.tsx) 接入按需生成标准一图流与全屏缩放/下载。
     - [lineupShareCode.ts](../src/shared/lineupShareCode.ts)、[compFavorites.ts](../src/desktop/compFavorites.ts)、[MetaCompsView.tsx](../src/components/MetaCompsView.tsx) & [LineupWorkshopView.tsx](../src/desktop/LineupWorkshopView.tsx)：实装 `PRTS1-` `deflate-raw` 分享码导入导出、`01 战术跟打` 来源单/多选（`全部 | 本地 | 线上 | ☆ 收藏`）与 4 维排行搜索。
  0. **阵容工坊布局优化、一图流攻略图闭环与 Ban 选防误判配置（`b3ee9f6`）**：
     - [LineupWorkshopView.tsx](../src/desktop/LineupWorkshopView.tsx) & [lineupWorkshop.css](../src/desktop/lineupWorkshop.css)：顶栏二行右置「新建空白 / 载入本地 / 复刻公式 / 导出一图流 / JSON ▾」，保存成功弹窗移除「复制社区分享 JSON」改为「导出一图流攻略图」，`全回合轴` 铺满右侧高度；`打法与出装` 新增「Ban 选可用性配置（核心必留条件）」（`strictCoreOnly`、关键不可 Ban 干员与最多 5 项卡片/核心盟约）。
     - [lineupInfographic.ts](../src/desktop/lineupInfographic.ts)、[DesktopCompGuide.tsx](../src/desktop/DesktopCompGuide.tsx) & [MetaCompsView.tsx](../src/components/MetaCompsView.tsx)：新增零依赖 Canvas 2D 黑金风一图流 PNG 渲染（含安全文字回退、压缩 WebP/JPEG 自动绑定及上传/粘贴替换与恢复），`01 战术跟打` 支持「自建站位图 | 一图流原图」切换与放大，选择页自建卡支持 `coverOps` 与精简 `cardCovenants`，并由 [tacticalLogic.ts](../src/utils/tacticalLogic.ts) 修复按需副盟约误扣分及补齐关键干员所属核心盟约联动校验。
  1. **真实官方战场透视棋盘终版打磨（纯头像六阶边框 + 统一轻网格 + 全 20 场地独立机位校准，本次提交 + `0c3f66e`）**：
     - [sync-official-battlefields.mjs](../scripts/sync-official-battlefields.mjs) 与 [officialBattlefields.json](../src/data/officialBattlefields.json)：收录《卫戍协议·规程》全部 **10 张官方战场**（`#01–#06、#09–#12`）的 **20 张 910×512 官方纯净 WebP 原图**（共 1.73 MB）与 `ArknightsGameData` 官方 `10×4` 地块坐标（过滤 `hidden: true` 隐藏模板装置，剔除 `x=9` 相邻玩家过渡列）；按主题与场地写入 4 套独立镜头 `boardQuad` / `midBoardQuad`（荒漠/气球大道 `#01–#06`、谢拉格雪原 `#09/#11`、莱塔尼亚领袖 `#10/#12`、莱塔尼亚常规 `#10/#12`），全部 20 张图实测贴合至 ±1px；`resolveCatalogMap` 向下兼容 `desert-1` 等旧地图 ID。
     - [TacticalBoard25D.tsx](../src/desktop/TacticalBoard25D.tsx)、[LineupWorkshopView.tsx](../src/desktop/LineupWorkshopView.tsx) 与 [lineupWorkshop.css](../src/desktop/lineupWorkshop.css)：棋盘干员棋子精简为**纯头像 + 六阶等阶边框色**（`I` 灰 / `II` 绿 / `III` 蓝 / `IV` 紫 / `V` 金 / `VI` 橙）与金黄朝向箭头，彻底移除左上等阶标、右上序号标与底栏名称/血条（撤下 `×` 仅悬停显现，悬停 tooltip 保留完整信息）；普通可部署格取消红蓝高低台区分与高低错位告警，统一为极简透明网格框，仅重点高亮**特殊效果地块与装置**（射击台、活性源石地板、盐渍沼泽、决斗草坪、加速地板、阻隔工事），支持 `领袖场地 / 常规场地` 切换与拖小人四向滑动轮盘。
     - **「阵容评论」最终落地规格已锁定**（先同步至 [DesktopCompGuide.tsx](../src/desktop/DesktopCompGuide.tsx) 预留入口，待机器码账号上线后按此实装）：① 按**点赞数由高到低**排序；② 不设额外徽章，不设作者置顶补充块；③ 发言与回复统一每 **30 分钟一次**，且均支持**自行删除**。
  2. **`01 战术跟打` 精简 / 顶栏盟约高辨识胶囊 / 条件「站位预览」弹窗 + 拖小人定朝向（`5746213` / `7efebdc`）**：
     - [DesktopCompGuide.tsx](../src/desktop/DesktopCompGuide.tsx) 移除顶栏「阵容总览」「看原图」及右下「相关盟约」按钮；顶栏 `.d-header-covenants` 升级为结构化语义胶囊（核心黄 / 附加青 / 刚需实黄标 / 禁选红斜纹）；仅当阵容配置站位图时显示「站位预览」弹窗按钮；「本局适配」Tab 改为「阵容评论」预留入口（禁选冲突移至「打法与出装」顶部内联提示）。
  2. **Stage 1A 可热更赛季数据层 + Stage 1B「02 阵容工坊」双视图编辑器（`5feda5e`）**：
     - 新增 `src/data/seasonCatalog.ts`（支持 L1 `activeData.seasonPatch` 热更覆盖与订阅）与 `scripts/build-hot-patch.cjs` `--include-assets` 增量静态资产热更能力，为 12.2 卫戍赛季更新做好准备。
     - 完整落地双视图所见即所得「阵容工坊」（阶段与 R1–R15 推导/手动回合配置、10×6 真实地图多阵型站位与阿戈尔换位模板、禁选模拟预览卡、预览跟打、校验锚点跳转、一键复刻全部 40 套官方/社区阵容、与 `01 战术跟打`/悬浮窗/局域网副屏双向打通）。
     - 已在本机重打含最新 `PRTS-Worker.exe` 的 **`v2.4.0`** 自测底壳：`release/v2.4.0/PRTS-Stronghold-Full-2.4.0-Win64.exe`（235.11 MiB，SHA-256 `4f0783f9924bd746391d9770ea226a94edd34d5058725c5f7644fa211c4e5e54`，不入 Git）。
  2. **方案 A 立绘渐变干员卡 + 拖拽/弹窗/默认技能 + 移至 `02 阵容工坊` + 全区域拖滚（`df7dafb` / `e809e7c` / `4466445`）**：
     - 统一将工坊选卡池、舞台已上阵干员卡及 `01 战术跟打` 桌面干员卡升级为方案 A 左立绘右渐变风格（移动端 `MobileGuide` 保持原样），修复阶段推荐本数 `5本`/`6本` 裁切。
     - 补齐干员/装备从底部抽屉拖拽投放至舞台/整备区/干员卡、点击 `+ 添加干员` / `+ 选择装备` 弹出居中选卡弹窗、以及干员默认技能（`skill: 0`）与按真实技能数展示。
     - 将主导航调整为 `01 战术跟打` → **`02 阵容工坊`** → `03 实时战报` → `04 战术资料` → `05 趣味工具`；新建 `src/desktop/useDragScroll.ts` 接入全工坊滚动容器（底部抽屉支持右键/中键直接在卡片上拖滚且不干扰左键拖放）。
  3. **66 名纯 6★ 自选外援全链路闭环（`4466445` + 本次提交）**：
     - 新增 `src/data/assistOperators.ts`（66 名非商店预设 6★ 自选外援，已核除误录 5★ `响石`）与 `scripts/sync-assist-abilities.mjs`；补齐缺失 26 张 PRTS 本地头像与全部 63 名缺失外援的 `operatorReference.json` 离线 4/7 级技能/天赋/特性（总计 **209 名干员、209 条离线能力、143 名常规盟约图鉴不动**）。
     - 支持外援在干员库同时匹配 `V`/`VI` 阶与独立「外援」档位筛选，支持在选中编辑条切换 `Ⅴ阶`/`Ⅵ阶`，`01 战术跟打` `TacticalOperatorCard` 同步展示「外援」徽章，`OperatorDetails` 精准区分占位槽位与具体干员兜底。
     - 同步将「干员入库全链路闭环 / 多模型严分流与真窗烟测 / KV 热更与换机交接」3 条铁律固化进 [AGENTS.md](../AGENTS.md)。
- **此前基线改动（`058e08a` → `bc03f0e` / `4b40e7f`，均已合入 `origin/main`）**：
  1. **PC「04 战术资料」全量重构 + 盟约干员弹窗 + 防卡顿优化（`058e08a` / `7f1c3fc` / `247f8f7` / `bc03f0e`）**：
     - 补齐官方 CN `V3_1` 全量数据至 `src/data/pactEncyclopediaData.json` 与 `src/data/pactEncyclopedia.ts`：**143 名干员**（普通/精锐完整词条、`◆ X费`、机制分类、全部本地头像）、**26 项盟约**（核心/附加与满编质变结构化分段）、**70 件武器**（含 18 份转职合成攻略与 46 件进阶词条）、**61 个策略家**（全部本地头像与主动/被动操作徽章）、**17 名首领**（10 常规 R14 + 7 隐秘 R15 + 5 档难度血量）与 **456 种敌方单位**。
     - 界面交互：`PactEncyclopediaHub.tsx` + `pactEncyclopedia.css` 顶栏 6 主图鉴 + 2 辅助工具（`2D 站位`/`叠层模拟`）+ `/` 检索；高辨识机制胶囊、`RichEffectText` 数值与精锐质变亮黄块对比、武器/策略 26 盟约图文侧边抽屉、Boss 常规/隐秘筛选与侧边档案抽屉、盟约/策略页点击「查看 N 名干员」居中弹窗展示 I→VI 阶干员头像列表并支持叠开干员详情。
     - 性能防卡顿：`App.tsx` 与 8 个子页签按需挂载后保活（`KeepAlivePanel` 隐藏期间跳过 React 重渲染）、`React.memo` 五类卡片与轻量 `OpCardPortrait`、图片 `loading="lazy" decoding="async"`、富文本分词与头像解析模块级缓存、`useDeferredValue` + `startTransition`。
  2. **客户端常驻热更新自动轮询抓取修复（`a8fb731`）**：
     - `src/desktop/HotUpdateControl.tsx` 与 `src/mobile/MobileHotUpdateControl.tsx` 补齐启动 2s 兜底、常驻每 3 分钟静默轮询及窗口获焦/切回前台（60s 节流）自动检测，仍严格遵守每日首次或发现新补丁才自动弹窗的防打扰规则。
  3. **单屏 OCR 提速与点击必出进度条（`8e1f93b`）+ 手机端热更弹窗加固（`e7a45c3`）**：
     - `electron/covenant-ocr.cjs` / `electron/main.cjs`：拆开 `manualBusy` 与 `pollPromise`，手动点击立即发 `scanning` 并抢占中止后台轮询；单屏手动扫短暂 `setOpacity(0)` 避让主窗直截唯一屏幕（被其他窗口挡住时自动回退抓游戏窗口）；切换 `toJPEG(92)`（体积降 7.3 倍、热态 OCR 降半）+ 启动 1.5s 后台预热 WinRT 引擎；`src/desktop/battleBanSync.ts` 点击即乐观显示进度条（注：Electron 主进程 OCR 提速需重打 PC EXE 才向用户生效）。
     - `src/mobile/MobileHotUpdateControl.tsx`：弹窗新增 `availableUi.notes` 补丁说明展示，并在调用 `markHotUpdatePrompted` 前校验 `dialog.current` 挂载且对 `showModal()` 加 `try/catch`。
  4. **Cloudflare KV 私密托管热更包 & GitHub Releases 净化（`3e3b39a`）**：
     - 新建 KV 命名空间 `PATCHES`（`5ce778802cf04bb19e885fceeb8f2918`），Worker `prts-stronghold-api` v1.1.0（Version ID `e3e36ac6-eb7c-43c2-875b-0cc2b21eea69`）支持 `PUT/DELETE /v1/admin/releases/:tag/:filename` 并优先由 KV 透明分发 `cdn.arknightsprts.ggff.net/releases/*`（`X-PRTS-Asset-Origin: kv`）；已彻底清理 GitHub 上全部 8 条 `hot-*` 预发布与标签，公开 Releases 仅保留正式版。
- **云端热更新与发版现状（自测端 `3.1.0` 已授权验证通过后自动推送；向 `3.0.0` 公开版放量及 `tag` / Release 仍须明确指令）**：
  - **双层 `3.x` 版本体系约定（旧版 `2.2.0` / `2.2.3` / `2.4.0` 已彻底停用）**：测试/超管端 **`3.1.0`** → 公开四端 **`3.0.0`**（底壳基线 commit 为 `4ee4998`）；后续热更统一按 **`3.1.0` 先测 → 直接放量 `3.0.0`** 执行（URL 标签走 `hot-3x-p<N>`）。
  - **线上 `stable` 频道当前热更（2026-12-02 23:35 新增 `api.prts325.top` 双域名回退 + `3.1.0-p4` 测试端与网页广场上线校验通过）**：
    - 说明：针对部分国内运营商直连 `.ggff.net` 触发 `ERR_CONNECTION_RESET` 的问题，已部署 `prts-stronghold-api`（Version ID `1b294634-656c-4902-a312-44b3974d12a4`）正式绑定 `api.prts325.top` 与 `cdn.prts325.top`，社区接口启用 `api.prts325.top` ↔ `api.arknightsprts.ggff.net` 双域名回退、Electron 主进程代理旁路 + IPv4 回退（新底壳生效）、同步失败诊断提示与重试入口，并修复热更 `TimeoutError`（`The operation was aborted due to timeout`）重试与报错识别；
    - `stronghold/win`：
      - `3.0.0` 公开版 → **`3.0.0-p2`**（`https://api.arknightsprts.ggff.net/releases/hot-300-p2/PRTS-HotUI-stronghold-p2.zip`，`2,040,893 B` / `1.95 MiB`，`sha256=91dfbfd39e475830…`，`x-prts-asset-origin=kv`；合并下发：按 12.2 `V3_1_1` 数据库校准首领 DPS 参战干员名称与 12.2 本地历史战报、拦截 `#301→刻刀` 等 DIY/机关撞号、支持 5 本 / 6 本双本位外援独立识别与统计、优化全阶段盟约去重与未带变形同构体时不误显转职效果，并包含此前终盘锚定、隐藏凑数/纯外援未激活盟约与 28 字标题防爆框修复）；
      - `3.1.0` 测试端 → **`3.1.0-p4`**（`https://api.arknightsprts.ggff.net/releases/hot-3x-p5/PRTS-HotUI-stronghold-3.1.0-p4.zip`，`2,043,785 B` / `1.95 MiB`，`sha256=355599dfca43c950…`，`x-prts-asset-origin=kv`；社区 API 双域名回退、线上同步失败诊断提示与重试、热更超时错误识别，并包含此前 `3.1.0-p3` 全部校准修复；`npm test` 386/386 全绿 + Chrome CDP 双视口烟测通过）。
    - `stronghold/android`：
      - `3.0.0` 公开版 → **`3.0.0-p2`**（`https://api.arknightsprts.ggff.net/releases/hot-300-p2/PRTS-HotUI-stronghold-android-p2.zip`，`1,869,408 B` / `1.78 MiB`，`sha256=66e02fbfc628e117…`，`x-prts-asset-origin=kv`；与公开版同轮放量 `V3_1_1` Boss DPS 校准、撞号拦截、双本位外援与全阶段盟约去重修复）；
      - `3.1.0` 测试端 → **`3.1.0-p4`**（`https://api.arknightsprts.ggff.net/releases/hot-3x-p4/PRTS-HotUI-stronghold-android-p4.zip`，`1,869,408 B` / `1.78 MiB`，`sha256=66e02fbfc628e117…`，`x-prts-asset-origin=kv`）。
    - `telemetry/win`：`3.0.0` 公开版 → **`3.0.0-p1`**（`https://api.arknightsprts.ggff.net/releases/hot-300-p2/PRTS-HotUI-telemetry-p1.zip`，`1,840,645 B` / `1.76 MiB`，`sha256=c22f670135ec4844…`，`x-prts-asset-origin=kv`；同步下发 `V3_1_1` 首领 DPS 校准、撞号拦截与 5/6 本双本位外援独立建账）；`3.1.0` 当前 `ui=null`。
    - `telemetry/android`：`3.0.0` 公开版 → **`3.0.0-p1`**（`https://api.arknightsprts.ggff.net/releases/hot-300-p2/PRTS-HotUI-telemetry-android-p1.zip`，`1,788,874 B` / `1.71 MiB`，`sha256=35b4eb8b1c454a6e…`，`x-prts-asset-origin=kv`）；`3.1.0` 当前 `ui=null`。
    - 网页广场 `https://plaza.prts325.top` 已同步部署上线（Version ID `350e2d13-f95a-4736-b56d-69db69a8e508`）。
  - **最新本地出包矩阵（PC 2026-12-02 17:17 构建；Android 三包 2026-12-02 18:50 全新构建，已合入：弱网 15s/30s/120s 下载超时提档 + `Accept-Encoding: identity` + 自动重试 1 次 + 启动后台预检 + 悬浮窗抽屉模式支持热更新自动弹窗与直接更新 + 跟打页防吞弹窗，均输出至 `release/` 且不入 Git，未创建 tag / GitHub Release）**：
    - **公开版 `v3.0.0`（四端全配齐，开箱即默认可露希尔主题 + 线上广场跟打 + 原生 Ed25519 热更新 + 回退上一版本）**：
      - **PC Full `3.0.0`**：`release/v3.0.0/PRTS-Stronghold-Full-3.0.0-Win64.exe`（143.98 MiB / `150,973,514` B，SHA-256 `14fd476a2a856c4c65952cc830a15a144289149c623ac5f1698d27aff9312c7a`）
      - **PC Lite `3.0.0`**：`release/telemetry-3.0.0/PRTS-Stronghold-Lite-3.0.0-Win64.exe`（122.81 MiB / `128,770,450` B，SHA-256 `a3da28fca5f51a39bd1da44f201d0625e26978c1c918131416e7a9573a2e0ed7`）
      - **Android Full `3.0.0`**：`release/PRTS-Stronghold-3.0.0-Android.apk`（52.90 MiB / `55,473,937` B，VC `300`，SHA-256 `eac520c4f064f898efe672d3a5fa357eb67c873dcd24d53bd20445a1ffc62232`，v2/v3 签名校验通过）
      - **Android Lite `3.0.0`**：`release/telemetry-3.0.0/卫戍战报仪-Android-3.0.0.apk`（32.35 MiB / `33,918,628` B，VC `300`，SHA-256 `39f946c369cda376f782097f853705bc32a6654d13b680b0895471d3def8e69d`，v2/v3 签名校验通过）
    - **超级管理+自测端 `v3.1.0`（独立 `native=3.1.0` 热更通道隔离，登录 `qingshihen@gmail.com` 自动激活云端超管删阵/删评/工单收件箱权限）**：
      - **PC Full `3.1.0`**：`release/v3.1.0/PRTS-Stronghold-Full-3.1.0-Win64.exe`（143.98 MiB / `150,974,224` B，SHA-256 `459ccbbd9ed3853e54dfac83cda8084b2d92e11a8249a769213297ca4c51f196`）
      - **Android Full `3.1.0`**：`release/PRTS-Stronghold-3.1.0-Android.apk`（52.90 MiB / `55,473,937` B，VC `310`，SHA-256 `485adaadcaa2e702e2b5daedd71bcb035e34fc285c4fd57da8c91127edf057b8`，v2/v3 签名校验通过）
  - **已发布最新正式版本（`v2.2.0` · Latest，2026-11-30 基于 `3e3b39a` 全新构建四端）**：
    - Release 页面：`https://github.com/Tenkinoko-Hen/prts-stronghold/releases/tag/v2.2.0`
    - **PC 完整版**：`PRTS-Stronghold-Full-2.2.0-Win64.exe`（234.99 MiB / 246,402,655 B，SHA-256 `a3553f470e39ef36ec6920de3049375f4b1cae5e1c75768aa1c5d940cdd6de57`）
    - **PC 纯净版（Lite）**：`PRTS-Stronghold-Lite-2.2.0-Win64.exe`（121.31 MiB / 127,199,872 B，SHA-256 `df7053d3992036874902d1d72f1782ba1b20b6441cfdc6019aada99e901c36e9`）
    - **Android 完整版**：`PRTS-Stronghold-2.2.0-Android.apk`（145.13 MiB / 152,179,784 B，VC 220，SHA-256 `45cd555521e09cf98c19f99da8811c4cbffddab7140f86208e4f7e099d4e6bc5`，v2/v3 签名校验通过）
    - **Android 纯净版（Lite）**：`PRTS-Stronghold-Lite-2.2.0-Android.apk`（32.21 MiB / 33,775,183 B，VC 220，SHA-256 `85fe67cae7a2032fa04cedaa6f6bcf48e89f7b257188ba3613099bb07464f20a`，v2/v3 签名校验通过）
    - **配套工具**：`PRTS-C-Drive-Cleanup.bat`（标签 `PRTS-C盘残留与卸载清理.bat`，11,409 B）
  - **本机密钥状态**：本机 `work/secrets/` 已配齐全部仓外密钥（不入 Git）：`hot-update-ed25519.pem`、`cloudflare-admin-token.txt`、`cloudflare-api-token.txt`、`aliyun-dm-access-key-id.txt`、`aliyun-dm-access-key-secret.txt`、`code-pepper.txt`、`ip-secret.txt`。
- **下次接续第一步**：
  1. 执行 `git pull --ff-only origin main`，核对 `git log -n 10 --oneline` 与本文件；
  2. 收集用户对 `https://plaza.prts325.top` V2 新版网页的实机浏览/配阵反馈；待 12 月 2 日《卫戍协议》赛季平衡更新落地后，采集干员/装备/策略/战场变更数据，通过 `seasonCatalog` / `sync-assist-abilities.mjs` / `sync-official-battlefields.mjs` 同步全端并同步重刷网页广场；
  3. **仅在用户明确授权推热更新时**，为桌面端构建并下发含社区互通 Step 3 + 27 枚原版盟约 PNG（`--include-assets`）的 `2.4.0-p21` 热更先测后放量；若推进客户端深水区，则按计划衔接 **Phase 4（Electron 主进程森空岛攻略列表读取导入与注册表 `MachineGuid` 绑定）**。
- **已发布最新正式版本（`v2.1.0` · Latest，2026-11-27 15:01 同步刷新 PC 双包至 GitHub Release）**：
  - Release 页面：`https://github.com/Tenkinoko-Hen/prts-stronghold/releases/tag/v2.1.0`（PC 双包已基于 `ea4439a` 替换更新）
  - **PC 完整版**：`PRTS-Stronghold-Full-2.1.0-Win64.exe`（229.48 MiB / 240,628,926 字节，SHA-256: `ab7286d246cc52e865edcefcfb7bf9d13714bd15fec4fdc9cdfe56934cc2f73d`）
  - **PC 纯净版（Lite）**：`PRTS-Stronghold-Lite-2.1.0-Win64.exe`（126.64 MiB / 132,786,734 字节，SHA-256: `aae8d314af9ef472c8497108ac2a134b26c3ea225156fdb6d80c24c8661af8e3`）
  - **Android 完整版**：`PRTS-Stronghold-2.1.0-Android.apk`（143.04 MiB / 149,984,238 字节，VersionCode `210`，SHA-256: `2770e7bf4e538a8f3390217dbca106d582597d3fc10110402d0e53cb16e41db8`，v2/v3 签名校验通过）
  - **Android 纯净版（卫戍战报仪 Lite）**：`PRTS-Stronghold-Lite-2.1.0-Android.apk`（32.18 MiB / 33,746,446 字节，VersionCode `210`，SHA-256: `cf48ed430b4ed57a361229c5d5ef7c827a895e5d5f9e87f9cd2dfc559844d81c`，v2/v3 签名校验通过）
- **最近一次正式发布版本**：
  - **主线完整版（`v2.0.0` · Latest）**：
    - Windows 便携包：`PRTS-Stronghold-2.0.0-Windows-x64.exe`（229.42 MiB / 240,560,974 字节，SHA-256: `ff2d64b4…08a2b3e8`，已内置最新 `PRTS-Worker` 与去 AI 化文案）
    - Android 攻略随行包：`PRTS-Stronghold-2.0.0-Android.apk`（142.12 MiB / 149,025,407 字节，VersionCode `21`，SHA-256: `e1debc68…57d4f005c`，v2/v3 签名校验通过）
  - **纯 PC 轻量版（`lite-v2.0.1`）**：
    - Windows 便携包：`PRTS-Stronghold-Lite-Windows-x64-2.0.1.exe`（126.54 MiB / 132,685,303 字节，SHA-256: `971e8f64…cdcd21b6a`，剥离全部攻略、Boss 路线图与手机副屏，保留实时总览、牌库概率、伤害/Boss 统计、460px 侧边栏与桌面悬浮窗）
  - 宣传视频（输出至本地 `release/`，不入 Git）：`PRTS-Stronghold-2.0-Bilibili-16x9.mp4`（1920×1080）与 `PRTS-Stronghold-2.0-Douyin-9x16.mp4`（1080×1920）
  - 注意：若在新电脑打包最新 EXE，需先执行 `scripts/build-windows-worker.ps1 -Product stronghold`（或 `-Product telemetry` 打 Lite 版）生成本机 Worker；本机已安装并登录 `gh` CLI（大文件上传如遇代理重置可配合 `curl --http1.1 --limit-rate 3M`）。
- **近期已完成里程碑**：
  - **小米 14 真机实测 4 项 Android Bug 根治**（198/198 全栈测试 + Android 920 项 Java 测试 + 双产品构建全绿）：
    - **HUD 文本与本数修复（`MatchReport.tsx` / `OverlayService.java`）**：抓包运行或手动录 0 回合时不再以旧记录本 `R1 · 已录 0 回合` 覆盖悬浮窗；未选跟打阵容时底栏显示清晰实时引导，顶栏优先展示我方抓包真实商店本数。
    - **Android 实战四席盟约完整显示（`build-android.ps1` / `StrongholdEnemyCatalog.java` / `StrongholdWireDecoder.java` / `BattleCaptureState.java`）**：APK 打包接入 143 干员 `assets/operator_reference.json` 静态兜底与弯引号归一化，过滤 `position < 0` 整备区，修正 `独行` 恰好 1 人激活判定，彻底解决 `squadBondsBySeat` 为空时 HUD/弹窗不显示盟约的问题。
    - **极速模拟（18 项）与单人规程等级 15（26 项）Ban 选扫描（`CovenantDetector.java` / `CovenantScanState.java` / `CovenantScanService.java` / `covenantScan.ts` / `CovenantScanner.tsx`）**：放开全高裁剪读取左上角模式标题与底缘文字；增补小米 14 20:9 宽屏高偏移圆心采样（`3.85/4.35 × th`）；支持极速模拟 18/18 自动完成并标记其余 8 项受限，以及单人模拟双屏累积、底排 6 枚零歧义探测与明确上滑提示。
  - **Android Full / Lite 出怪与漏怪怪物图标全链路补齐 + 移动端 999 层盟约高亮**（196/196 全栈测试 + Android 879 项直跑测试 + 双产品构建全绿）：
    - **统一敌怪图集解析（`MobileCapturePanel.tsx` / `EnemyPortraitAtlas.java`）**：导出 `resolveEnemyPortraitIndex` 与 `MobileEnemyIcon`，Web 与 Java 双端统一支持 `boss_1..boss_17` 映射及 `_2`/`_3` 去尾缀回退。
    - **Android Full / Lite WebView 同构（`MobileApp.tsx` / `TelemetryMobileApp.tsx` / `telemetryMobile.css`）**：双端战报/实况页统一补齐带实机怪物图标的「漏怪怪种条」「未来两波出怪」与「Boss 排行卡」，四席盟约支持 `0..999` 钳位、100+/500+ 金黄/橙金高亮与 `+N` 溢出提示，并清零残留 `Microsoft YaHei UI` / `Consolas`。
    - **Android 原生悬浮窗（`OverlayService.java`）**：Full 与 Lite 漏兜页均开启双波并排出怪图标行（按品牌分色：Full `#FFE600` / Lite `#22D3EE`）+ 底部漏怪实机图标条。
  - **协防兜底条高对比度升级 + 全端 8 盟约 / 999 层叠层适配**（192/192 全栈测试 + Android 872 项直跑测试 + 双产品构建全绿）：
    - **协防进度条卡片（`battleReports.css` / `BattleReportRounds.tsx`）**：升级四席位色条为高饱和渐变（含 4 席亮紫 `#7c3aed -> #c084fc`）、10px 25% 微刻度轨道与右侧亮边高光；强化 `is-out` / `is-in` / `is-peer` 卡片左侧 3px 主题强调边与标题对比度，数字升级为等宽带框徽章并标 `只`。
    - **8 盟约 + 999 层全端适配（`combatTelemetry.ts` / `covenantBonds.ts` / `SeatTelemetryStrip.tsx` / `HudStripApp.tsx` / `OverlayService.java`）**：新增 `active_bonds` 解析与 `0..999` 钳位及 `high (>=100)` / `max (>=500)` 终末地金黄/橙金分级；PC 主界面宽屏支持最多 8 盟约自动换行、紧凑 4 盟约 `+N` 溢出悬浮全览；PC HUD 与 Android 原生悬浮窗单行展示最高 3 枚胶囊 + 醒目 `+N`（非穿透态可点击展开/Toast 查阅全部盟约），保持零横向裁切、零垂直滚动条。
  - **全端 HUD 字体统一 + 2K/小米 14 字号重构 + 5 项实局数据口径 Bug 根治**（191/191 全栈测试 + Android 872 项直跑测试 + CDP 三档零裁切实测全绿）：
    - **PC 悬浮窗（`hud-overlay.cjs` / `HudStripApp.tsx` / `hudTelemetryViewModel.ts`）**：全量中文字体统一回 `Source Han Sans CN`（`var(--font-sans)`），仅纯数字/短码走 `var(--font-mono)`；新增持久化 3 档缩放（`sm 500×248` / `md 580×280` 2K 默认 / `lg 660×316`）与顶栏 `小/中/大` 快捷切换，最低字号 `≥11px`（`sm ≥10.5px`），三档漏兜 2×2+高漏底栏一屏零滚动条无裁切，底部双波无半截头像裁切。
    - **Android 原生悬浮窗（`OverlayService.java`）**：彻底移除 `Typeface.MONOSPACE`，统一 `prtsSans` + `prtsNumeric`（`sans-serif-condensed` + `tnum`），按小米 14 6.36" 横屏（`~840×378dp`）提档至 `10–12.5sp`、横屏宽 `448dp`。
    - **5 项实测数据修复**：① `covenantBonds.ts` 接入 143 干员 `operatorReference.json` 兜底与引号归一化，同步 `BattleCaptureState.java` 跨席查找，修复 1/2/4 席盟约漏显；② `HudStripApp` 漏兜统一复用 `roundMetrics`，并修复全队均漏回合误显 `1` 与误标 `零逃`（同步修 `SeatTelemetryStrip.tsx`）；③ `buildHudBossTeamData` 改为逐席合并 `bossDamage/bossOfficial/bossUplink/bossPercent`，修复 R14 4 人榜漏掉 `#3` 席位；④ `BattleReportPanels.tsx` 统一 R15 Boss 排行分母、合作圆环中心为全队输出、清洗弯引号并优化状态文案；⑤ `stats.py` 负数坐标归入整备，`SeatLineupsStrip` 未分整备时标 `持有 X 枚`，R11 队友互兜按施救者席位着色并去重胶囊。
  - **全四端终版 UI 同构升级 + MuMu 防挡收起联动 + 双悬浮窗瘦身闭环（`84cfd8d`，1,064 项全栈/Fuzz/真机 DOM 验证全绿，已出 `2.0.6` 全四端测试包）**：
    - `src/desktop/covenantBonds.ts` + `SeatTelemetryStrip.tsx`：统一 PC Full `02 实时战报`、PC Lite `总览` 与 MuMu 贴边抽屉的四席双轨态势条（`兜(青)/漏(橙+红)` + `♥HP` + `1–6本` + 在阵干员去重与转职装备 `+1` 实时激活盟约 + 淘汰灰态回流提示）。
    - `electron/mumu-layout.cjs` / `hud-overlay.cjs` / `main.cjs` + `MumuDrawerApp.tsx` / `TelemetryApp.tsx` / `HudStripApp.tsx`：PC Full 与 PC Lite 同步支持 `inside-right` 防遮挡黄条一键收起至 `460×188` 顶部微缩 HUD ⇄ 恢复贴边，Lite 460px 窄栏自动折叠多禁选胶囊，PC HUD 升级双波并排与零漏底栏自动折叠，并严格区分 Full 黄 `#FFE600` / Lite 青 `#22D3EE`（含异常守护卡）。
    - `src/mobile/MobileApp.tsx` / `mobileSession.ts` + `android/.../OverlayService.java`：Android Full 补齐第 4 页签「战报」（5 页签 `[识别|方案|跟进|战报|资料]` 闭环），原生横屏悬浮窗纵向瘦身 `-43%` 至 `~136dp`（Full/Lite 统一 `376dp` 2×2 宽卡、下两波单行同排、零漏底栏自动 `View.GONE`、双品牌分色）。
  - **PC 端自动适配 MuMu 模拟器 + 方案 A 右侧贴边战术抽屉专属 UI**（172/172 测试全绿，双产品构建通过）：
    - `electron/prts_battle_core/windows_capture.py` & `live.py`：纯 Win32 `ctypes` 识别 `Arknights.exe`（优先级最高）与 MuMu 家族进程及标题匹配 `明日方舟 / Arknights` 的可见未最小化窗口坐标（`DwmGetWindowAttribute` 优先、回退 `GetWindowRect`），`game_connections` 针对 MuMu 过滤回环与 `5037/5555/7555/16384–16500` 控制面端口，去重上报 `source` 事件。
    - `electron/mumu-layout.cjs` / `main.cjs` / `hud-overlay.cjs` / `battle-reports.cjs` / `preload.cjs`：未检测到 MuMu 运行明日方舟时 100% 沿用原有 PC 流程；检测到后完整版自动切入 `mumu-drawer`（右侧留白足够则零遮挡贴外侧右边，空间不足则叠放至 MuMu 内侧最右 28% 并置顶），支持一键「全屏（尊重本次会话手动切回）」、「收起至 MuMu 顶部微缩悬浮条（悬浮条提供『展开抽屉』一键恢复）」、「重新吸附」及退出 MuMu 自动复原。
    - 新建 `src/desktop/MumuDrawerApp.tsx` + `src/desktop/mumuDrawer.css`（终末地黄 `#FFE600` × PRTS 青 `#00E5FF` 4 签抽屉：`总览` / `跟打` / `牌库` / `战报`），与标准三域共享 `records` / 禁选 / 阵容 / 回合状态；Lite 版同步共享底层 MuMu 抓包并标识来源；支持 `?mumu-demo=1` / `?mumu-demo=coop_boss` 演示预览。
  - **PRTS Stronghold Lite（资深玩家战报仪）PC 端完整 UI 落地**（`products/telemetry/` 升级，166/166 测试全绿，双产品构建通过）：
    - 彻底剥离阵容/站位攻略与 `boss-routes` 路线图（仅保留 `avatars` + `fonts`），视觉切换为低疲劳 PRTS 遥测青 `#22D3EE` + 哑光钢蓝 `#3698CC` 深黑仪器风。
    - 重构 `TelemetryApp.tsx` 与 `telemetryLite.css` 为 40px+34px 极简双行仪器顶栏，新增默认首页 `LiteCockpitView.tsx`（实时驾驶舱：四席态势条 + 波次出怪雷达 + 近期回合速览 + 场上/心仪牌池盯防 + 实时算力 Top 5 / Boss 削血自动切换，以及待机三段式自检面板）。
    - `electron/main.cjs` + `preload.cjs` 新增 `windowLayout` IPC，支持一键切换 `1180×740` 宽屏驾驶舱 ↔ `460px` 右侧贴边伴随窄栏（自动置顶并持久化上次窗口形态与位置）。
    - `BattleReportDeckPool.tsx` 与 `HudStripApp.tsx` 补齐无攻略模式下的「追踪我场上干员」与本席在阵干员自动盯防；`MobileApp.tsx` 配对 PC Lite 时自动切换无线副屏为无攻略纯净态。
    - 浏览器实测覆盖 `?lite-demo=coop_elim`、`coop_boss`、`standby` 与 `460×820` 窄栏全页无遮挡无横向溢出。
  - **Boss 伤害多图组合看板 + 导出战报文档重构与干员头像内嵌 + 悬浮窗双页模式 + 双端出包 v1.4.23 / v1.4.14**（`e0e78fd`，166/166 测试全绿，双产品构建通过）：
    - `BattleReportPanels.tsx` / `battleReports.css` 重构 `BossDamage` 为 2 层互补图看板：顶部 4 格 KPI 速读 + 按席位归因分段首领削血条（修复未结算时混用旧 `boss_ratio` 导致的占比冲突）；下方双栏组合「SVG 环形占比图 + 紧凑阵亡未参战标签」与「规整刻度微网格参战干员输出排行（带头像与席位同色标识）」。
    - `battleReportExport.ts` / `battleReportPortraits.ts` / `battleReportDocument.ts` / `battleReportDocument.css` 全面重构离线 HTML / PNG 导出文档为 PRTS × 终末地 `// 简报` 工业 BI 版式：新增离线 `data:image/png` 干员头像精灵图拼接（零外链、零 `src=`、100% 满足原 CSP 规范），覆盖席位阵容头像、Boss 干员排行与算力明细；同步新增内嵌 SVG 回合承压柱图与 Boss 分段血条/环形图组合。
    - `HudStripApp.tsx` 普通波次升级为解锁态可切换双页（`牌池+出怪` ↔ `队友态势`），自动记忆偏好并锁定穿透态保持所选页；跨窗口监听 `localStorage` 同步「当局牌库」心仪目标（无心仪时自动追踪 `hud.syncGuide` 同步的当前阵容核心干员），实时显示余量/单刷率/`在售`/红警`池空` + 带头像本波/下波出怪预告；首领战自动切参战干员伤害条 + DPS。
    - 修复 `electron/prts_battle_core/stats.py` `deployed_count` 混入装备/陷阱坐标导致 `在场 > 持有` 的溢出 bug，以及 `src/data/prtsAvatars.ts` `resolveOperatorAvatars` 未剥离引号导致 `“暴躁铁皮”` 显示文字回退的问题（补齐双端回归测试）。
  - **手机专用横屏无线副屏 + PRTS Wiki 装备全图标 + 实测体验优化**（`bb9f2ae`，165/165 测试全绿，双产品构建通过）：
    - 安卓原生新增 `PRTSDisplay.setSecondScreenMode` 桥接（`MainActivity.java` / `GuideWebView.java` / `LanSyncBridge.java`）：配对连接电脑后自动收起悬浮窗并切入全屏沉浸横屏 + 屏幕常亮，断开即自动恢复竖屏回到手机攻略界面；前端新建 `MobileSecondScreen.tsx` / `secondScreen.css`（支持 `态势总览` / `阵容攻略` / `当局牌库` / `战报兜底` / `算力/Boss` 自由切换及待开局态）；`lan-sync.cjs` 局末保留最后战报防白屏。
    - 离线合入 PRTS Wiki 全部 136 枚卫戍协议道具官方图标（`src/desktop/equipPortraits.png` + `equipPortraits.json` + `EquipIcon.tsx`），65/65 商店装备 100% 匹配。
    - 修复 `BattleReportDeckPool.tsx` 切页重置心仪干员/装备问题（按对局键持久化，新局自动重置）。
    - 精简 `BattleReportRounds.tsx` 承压趋势图高度至 `82px` 并限制选中列宽；悬浮窗普通波次增加 `普通波次 · 首领战自动切 DPS` 透明提示。
  - **终末地 `// 简报` 工业 BI 图表重构 + 悬浮窗角色头像 + 全端字体统一 + 双端打包 v1.4.22 / v1.4.13**：
    - 新建 `src/desktop/prtsChartKit.ts`，全量收敛图表为克制哑光终末地工业色板（钢蓝 `#3698CC` / 战术赭黄 `#D8BF4B` / 告警红 `#D64840` + 微网格底纹），实现平滑无过冲单调样条 DPS 趋势图（含均值虚线与峰值直标）、规整坐标轴的 SVG 回合承压分组柱图与各阶牌池「余量蓝 / 消耗黄」堆叠柱图、0–100% 标尺对比条与 5 阶哑光环形图。
    - 悬浮窗（`440×176`）全面补齐干员头像 Icon（首领战每行 18px 头像 + 普通波次在场标签 16px 头像）与统一暗色细滚动条。
    - 全端（PC 主界面 / 图表 SVG / 悬浮窗 / 导出文档 / Android 端与相册长图）统一为 **Source Han Sans CN（思源黑体）+ Bahnschrift / DIN Alternate 工业等宽数字**，清零 Consolas/system-ui 混杂；同时修复 `build-android.ps1` 非提权壳层 `Set-Acl` 权限报错（改用 `[IO.Directory]::SetAccessControl`）。
  - **实测问题全量修复 + 「当局牌库」新功能**（`9c32238`，165/165 测试全绿）：
    - 离线集成官方 V3_1 全量字典 `stronghold_catalog.json`（1,437 干员/衍生物 + 135 策略家 + 310 干员棋子 ID + 116 装备/陷阱 ID + 65 商店装备 + 26 模式元数据），修复英文 ID 泄露与 58 人整局牌库误当场内阵容（`+50`）问题。
    - 解除 `BOSS_ROUNDS = (14, 15)` 硬编码，完整支持单人极速模拟 R9 等动态首领回合与单兵结算文案；同步修复移动端 LAN 导入动态首领伤害与已淘汰回合过滤。
    - 队友淘汰席位自动灰态斜纹并标 `已淘汰 · R×`，不伪造 0 漏怪且持卡自动回流共享池；`我` 徽章严格锁定真实本机席位，新增 `回我视角` 与局末自动保留回放防白屏；忽略本机阵亡后观战 311 包。
    - 新增「当局牌库」标签页：实时余量扣除（普通=1/金卡=3/阵亡回流）、1–6 本沙盘切换、精准超几何单刷/5刷/10刷/期望资金/升本收益对比/三连三选一概率，支持一键导入当前攻略核心阵容。
- **未完成项 / 已知问题与公司电脑接续第一步**：
  - **接续第一步**：执行 `git pull --ff-only origin main`，核对 `git log -n 10 --oneline` 与上方最新快照；如需推热更新或重新部署 Cloudflare Worker，先确认 `work/secrets/` 密钥齐全（并严格遵守「用户未明确指令不自动推热更新 / 发版」约定）。
  - **待跟进验收与后续规划**：
    1. **公网网页广场 `https://plaza.prts325.top` V2 用户体验实测反馈**（含浏览器无痕/登录发阵/评论 30 分钟冷却/移动端跟打与 `/wiki` 图鉴）；
    2. **桌面端热更新待授权发版**：Step 3 桌面端社区互通 + 27 枚 `public/assets/bonds/*.png` 尚未下发到桌面 KV 热更（当前线上仍维持 `2.2.0-p4` / `2.2.3-p4` / `2.4.0-p20`），待用户验收并明确下令后再发；
    3. **12.2 赛季数据跟进 & Phase 4 原生主进程扩展**：跟进游戏《卫戍协议》最新平衡/赛季变动，以及 Electron 主进程森空岛攻略抓取导入与 `MachineGuid` 绑定（详见 [docs/CLOUD_HOTUPDATE_AND_COMPS_PLAN.md](CLOUD_HOTUPDATE_AND_COMPS_PLAN.md)）。
