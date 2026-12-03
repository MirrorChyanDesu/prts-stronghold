# PRTS Stronghold 跨设备通用接续文档（HANDOFF）

本文件随 `origin/main` 自动同步，用于家里电脑 ↔ 常用电脑之间零摩擦接续开发。  
**换机开干**直接说 **「上班」**；**准备收工/换机**直接说 **「下班」**（详见 §3）。

---

## 1. 仓库与协作约定

- **远程仓库**：`https://github.com/Tenkinoko-Hen/prts-stronghold.git`（唯一开发主线 `main`，不建长期平行分支或子模块）
- **规则与技能单一真相源**：所有协作铁律与 SOP 技能集中在 [AGENTS.md](../AGENTS.md) 与 `.agents/skills/`（`prts-kv-hotupdate`、`skland-import`、`self-retrospective`），本机全局 `~/.gemini/GEMINI.md` 留空，随 `origin/main` 双机自动同步。
- **严禁提交**：`dist/`、`dist-plaza/`、`work/`、`release/`、`.exe`、`.apk`、任何签名密钥（`.jks`/`.p12`/`.pfx`/`.clixml`）、真实对局战报 JSON、玩家名、原始抓包，以及本机临时未跟踪工具（如 `docs/Npcap残留清理修复.bat`）。
- **禁止未经授权执行**：`git tag`、GitHub Release、`git push --force`。

---

## 2. 当前架构基线（请勿回退）

1. **单主线三端产物**：
   - **完整版（`products/stronghold/`）**：`PRTS Stronghold`（`com.prts.stronghold` / `com.prts.stronghold.mobile`），PC 5 域桌面终端 + 悬浮窗 + MuMu 贴边抽屉 + 无线副屏；Android Full 随行版（免 Root，严格不含阵容工坊与趣味工具）。
   - **纯净版（`products/telemetry/`）**：`PRTS Stronghold Lite · 卫戍战报仪`（`com.stronghold.telemetry`），仅保留战报与实时态势，剥离攻略与桌面盟约 OCR。
   - **公网网页广场（`src/plaza/` → `dist-plaza/`）**：托管于 Cloudflare Workers Static Assets（`prts-stronghold-plaza` → `https://plaza.prts325.top`），含首页、阵容广场、在线配阵与免登录卫戍图鉴。
   - 共享源码统一经 `src/brand/productBrand.ts` 读取品牌，禁止硬编码单一产品名；全端默认启用「"全能的"可露希尔」主题并保留「工业黑金」双主题切换。
2. **采集与原生底座**：
   - PC 端采用纯标准库 Python `PRTS-Worker`（`electron/prts_battle_core/*`）+ Windows 原生 OCR 禁选兜底 + 零注入算力采样 + Npcap 检测安装，默认管理员启动。
3. **云端线上架构（零扣费熔断已生效）**：
   - **API / 媒体 / 热更 Worker（`prts-stronghold-api`）**：主域 `https://api.prts325.top` & `https://cdn.prts325.top`（`.ggff.net` 仅作存量 `v3.0.0` 旧壳兼容回退）。
   - **D1 数据库（`prts-stronghold-db`）**：migrations `0001..0004`（`releases` / 账号 / 广场阵容 / 评论 / 短分享码 / 工单），支持 `SUPER_ADMIN_EMAILS=qingshihen@gmail.com` 超管权限。
   - **存储与发信**：KV `PATCHES` 私密托管热更包；R2 `prts-stronghold-media` 启用 `8.0 GB` / 月写 20 万 / 月读 150 万硬熔断 + D1 防穿透；阿里云华东 1 DirectMail `mail.prts325.top`（`noreply@mail.prts325.top`）启用日限 180 / 累计 1,900 硬熔断；安装包分流夸克网盘（`https://pan.quark.cn/s/ef6c74639c03`）。

---

## 3. 上下班与换机操作手册

### 3.1 快捷口令「上班」（换机开干 / 新开主会话）

1. **安全同步远端**：执行 `git fetch origin && git status --short`。若工作区干净，直接执行 `git pull --ff-only origin main`；若存在未提交改动或检测到并发会话施工，先汇报现状不强覆盖。
2. **重读最新规则与现状**：在 `git pull` 之后**必须重新读取**最新 [AGENTS.md](../AGENTS.md)、扫描 `.agents/skills/` 清单、阅读下方 §4 快照与 `git log -n 10 --oneline`，确保双机最新规则与技能 100% 生效。
3. **本机条件核对**：若 `package-lock.json` 有变动先跑 `npm install`；若本轮需执行 KV/D1/Worker 部署，核对仓外 `work/secrets/` 是否齐备（`hot-update-ed25519.pem`、`cloudflare-admin-token.txt`、`cloudflare-api-token.txt`、`aliyun-dm-access-key-id.txt`、`aliyun-dm-access-key-secret.txt`、`code-pepper.txt`、`ip-secret.txt`，均不入 Git）。
4. **输出接续简报**：用 **≤ 5 行**汇报当前最新 commit、线上服务与热更状态、未完成项及下一步，等用户拍板开干。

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

### 3.4 快捷口令「下班」（收工 / 准备换机前）

1. **并发与脏树防误提交**：确认无运行中的子代理/后台任务；检查 `git status --short`，确认不夹带并行会话半成品改动或禁提文件，按白名单精准 `git add`（**严禁盲目 `git add -A`**）。
2. **三端验证**：本轮有源码改动时，跑完 `npm test` + 三端构建（`build:telemetry → build:plaza → build`，`dist/` 留 `stronghold`）。
3. **覆写精简 §4 快照（严格控制在 ≤ 60 行）**：直接**覆写**下方 §4，仅保留「当前基线与测试结果」「线上生产实时态」「近两日核心改动（3–6 条）」「未完成项 / 代码与线上及底壳差异 / 下次接续第一步」；更早历史直接查 `git log`，**禁止向本文件无限堆叠历史流水账**。
4. **提交推送与收工单**：提交并推送至 `origin/main`（不打 tag、不发 Release），返回最新 commit hash、3 行交接摘要，以及 1 行轻提醒（是否临近双日复盘或周期森空岛迁阵）。

---

## 4. 当前状态快照（滚动覆写，保持精简）

- **最后更新**：2026-12-03 11:25（热更防断流与阿里云 OSS 国内双源架构落地 + `3.1.0-p7` 双源实网验通）
- **同步基线提交**：`1f6f726` + 本次快照更新
- **最新验证结果**：`npm test` **405/405 全绿**（`tsc --noEmit` + TS `215/215` + Node `116/116` + Python `74/74`）+ Android Java `HotUpdateManagerTest` **74/74 全绿** + 三端构建通过（`dist/` 停留 `stronghold`）+ `stronghold/win` `3.1.0-p7` 阿里云 OSS + CF KV 双源实包校验全绿
- **线上生产实时态**：
  - **后端 API**：`prts-stronghold-api`（当前线上 Version `caf2c98d-e33b-4c74-95c1-0d73fdd1e05a`；仓库 `cloudflare/src/worker.mjs` 已新增 OSS `mirrorUrls` 校验待有 wrangler 令牌时择机部署，现网 Worker 已可无损存储并透传 `mirrorUrls`）。
  - **阿里云 OSS 国内镜像桶（热更加速主源）**：`prts-stronghold-hot`（华东 1 杭州 · 标准本地冗余 · 私有 ACL），精确域名 `prts-stronghold-hot.oss-cn-hangzhou.aliyuncs.com`，仅对 `releases/*` 开放匿名 HTTPS 只读（禁列目录、一键开启「阻止公共访问」即可毫秒熔断回退 CF KV）；最小权限 RAM 子账号 `prts-hot-uploader` 密钥存本机 `work/secrets/aliyun-oss.json`（不入 Git）。
  - **网页广场**：`https://plaza.prts325.top`（`prts-stronghold-plaza` Version `28e8f66e-20e5-4d67-b5db-e7d27d716460`）。
  - **D1 阵容库（`prts-stronghold-db`）**：序列 I（`act3autochess-v3_1_1`）共 **29 套**可见线上阵容（24 套 `@官方` 森空岛精选 + 5 套玩家共创）+ 序列 0 历史 41 套。
  - **KV + OSS `stable` 热更现网（双层 `3.x` 通道，顶层 `ui=null`）**：
    - `stronghold/win`：`3.0.0` → **`3.0.0-p3`**（`hot-300-p3`，`2,045,808 B`，纯 CF）｜ `3.1.0` → **`3.1.0-p7`**（`hot-3x-p9`，`2,045,873 B`，`sha256=3cdb28dbdc7fbdcd…`，**OSS 国内镜像 + CF KV 双源已实测验通**）
    - `stronghold/android`：`3.0.0` → **`3.0.0-p3`**（`hot-300-p3`，`1,873,199 B`）｜ `3.1.0` → **`3.1.0-p5`**（`hot-3x-p8`，`1,873,199 B`）
    - `telemetry/win`：`3.0.0` → **`3.0.0-p2`**（`hot-300-p3-lite`，`1,843,845 B`）｜ `3.1.0` → `ui=null`
    - `telemetry/android`：`3.0.0` → **`3.0.0-p2`**（`hot-300-p3-lite-a`，`1,791,987 B`）｜ `3.1.0` → `ui=null`
  - **双源兼容约定**：存量老 `3.0.0` 底壳未退役前，`ui.url` 继续使用 `https://api.arknightsprts.ggff.net/releases/...`（旧壳自动忽略 `mirrorUrls` 不断更）；新版底壳优先走 `ui.mirrorUrls`（阿里云杭州 OSS 三网直连），遇 `403` 熔断或网络故障自动回退 `api.prts325.top` → `.ggff.net`。
- **近期核心改动（12-03）**：
  - `25c17ee`：全套构建脚本（`build-android.ps1` / `package-windows.cjs` / `build-windows-worker.ps1`）自动清理中间产物防堆积 + 新增 `npm run clean:work`（`scripts/clean-workspace.ps1`）与沙箱单测；公司机清理历史冗余释放 **87.2 GB**。
  - `1f6f726`：根治 PC 端 `The operation was aborted`（`AbortError`）误判掐死回退链的致命 BUG，新增 **15s 停滞快切 + `Range` 断点续传 + 中文报错归类**；PC / Android / Worker 三端精确放行 `prts-stronghold-hot.oss-cn-hangzhou.aliyuncs.com` 支持 `mirrorUrls` 国内优先与 403 熔断回退；新增零依赖上传校验脚本 `scripts/upload-oss-patch.cjs`。
- **未完成项 / 代码与线上差异 / 下次接续第一步**：
  1. **阿里云账号充值 & 重打最新底壳**：提醒给阿里云充值消除 `¥ -0.01` 欠费（保障 OSS + DirectMail）；待确认后重打含 `1f6f726` 主进程/安卓原生修复与 OSS 白名单的新版底壳（Windows Full/Lite `3.0.0` + Full `3.1.0`、Android Full/Lite `3.0.0` + `3.1.0`），并按需为 `3.0.0` 公开热更补挂阿里云 OSS `mirrorUrls` 后替换网盘。
  2. **部署新版 `prts-stronghold-api` Worker（低优）**：在具备 wrangler 认证的环境下部署 `cloudflare/src/worker.mjs`，补齐后端 `mirrorUrls` 严格白名单校验（现网已兼容透传，不阻塞使用）。
  3. **周期运营排期**：按 `.agents/skills/skland-import` 每隔几天增量迁移森空岛新优质阵容（上次：`2026-12-02` 24 套）；`self-retrospective` 当前 `iteration_count = 2`。
