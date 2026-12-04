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
   - **公网网页广场（`src/plaza/` → `dist-plaza/`）**：托管于 Cloudflare Workers Static Assets（`prts-stronghold-plaza` → `https://plaza.prts325.top`），含首页、阵容广场、在线配阵、免登录卫戍图鉴与 `05 留言板`（`/board` 共创讨论/建议投票/Bug 看板/私密工单）。
   - 共享源码统一经 `src/brand/productBrand.ts` 读取品牌，禁止硬编码单一产品名；全端软件与网页广场统一支持四套终端主题切换（「卫戍协议终端」「乌萨斯齐心团」「"全能的"可露希尔」「工业黑金」）。
2. **采集与原生底座**：
   - PC 端采用纯标准库 Python `PRTS-Worker`（`electron/prts_battle_core/*`）+ Windows 原生 OCR 禁选兜底 + 零注入算力采样 + Npcap 检测安装，默认管理员启动。
3. **云端线上架构（零扣费熔断已生效）**：
   - **API / 媒体 / 热更 Worker（`prts-stronghold-api`）**：主域 `https://api.prts325.top` & `https://cdn.prts325.top`（`.ggff.net` 仅作存量 `v3.0.0` 旧壳兼容回退）。
   - **D1 数据库（`prts-stronghold-db`）**：migrations `0001..0005`（`releases` / 账号 / 广场阵容 / 评论 / 短分享码 / 工单 / 共创留言板），支持 `SUPER_ADMIN_EMAILS=qingshihen@gmail.com` 超管权限。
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

- **最后更新**：2026-12-04 22:50（全端完成 Neon 多轮严苛终审 `APPROVE` + Carbon 4,363 项无上下文红队盲测 `PASS` 收口，零 P0/P1）
- **同步基线提交**：`origin/main` 实时同步（`v3.0.0` GitHub Release 仍基于 `23f5e19` 底壳）
- **最新验证结果**：`npm test` 全绿（`tsc --noEmit` + TS `250/250` + Node `136/136` + Python `75/75` + Android **9 套 Java 测试套件 3,181 项断言已并入 `npm test`**）+ 三端构建与 `1440×900` / `1024×700` / `375×812` / `416×820` 四主题×三档大字真窗看图验收通过
- **线上生产实时态**：
  - **公网边缘接入（腾讯云 EdgeOne 个人版 · 异构双云主通道）**：站点 `prts325.top`（`zone-3y5o21bm0ljp` · 有效期至 `2027-01-03` · 自动续费已关 · **5 GB/天 全站流量封顶策略**），Cloudflare DNS 灰云 CNAME 接入 `plaza / api / cdn.prts325.top` → `*.eo.dnse0.com`。
  - **后端 API & 异构保底源站**：`prts-stronghold-api`（现网 Version `af352fa1-6d42-43cf-9f50-04f241bb5d71`；**注：最新 `cloudflare/src/*` 原子限流/隐私脱敏/缓存隔离与 R2 8GB 熔断保护代码已合入 `main`，待用户确认后执行 `wrangler deploy` 更新线上 Worker**）。
  - **网页广场**：`https://plaza.prts325.top`（现网 Version `fc3647e6-0c16-49c8-9bfe-ac186faf3c33`；**注：本地 `dist-plaza/` 已剥离首屏 211KB `data-encyclopedia` 预加载并完成三档护眼大字与窄屏顶栏修复，待用户确认后同步部署**）。
  - **阿里云 OSS 国内镜像桶（热更加速主源）**：`prts-stronghold-hot.oss-cn-hangzhou.aliyuncs.com`（仅 `releases/*` 匿名只读）。
  - **D1 阵容库（`prts-stronghold-db`）**：序列 I 共 **29 套**可见线上阵容 + 序列 0 历史 41 套。
  - **KV + OSS `stable` 热更现网（尚未推送 `12-04` 补丁，待用户拍板热更或重打新底壳）**：
    - `stronghold/win`：`3.0.0` → `3.0.0-p5` ｜ `3.1.0` → `3.1.0-p8`
    - `stronghold/android`：`3.0.0` → `3.0.0-p5` ｜ `3.1.0` → `3.1.0-p5`
    - `telemetry/win` & `telemetry/android`：`3.0.0` → `3.0.0-p4` ｜ `3.1.0` → `ui=null`
  - **本机底壳与最新源码差异（重要边界）**：`release/` 现存 6 枚 `3.0.0`/`3.1.0` 底壳基于 `23f5e19`；`12-04` 新增的原生层修复（安卓 `StrongholdVpnService` 防空转卡爆/纯 `RST`/重连 `Api30Impl` 自识别、`OverlayService` 首点弹软键盘与切阵仅刷标题、`LanHostServer` 平板副屏主机；PC `hud-overlay.cjs` 贴底恢复/`canFocusMain`/`safeGpu`、`plaza-net.cjs` Keep-Alive `beforeSend` 修复、`lan-sync.cjs` USB 隧道、双端 OCR 修复）**须重打新底壳（APK + EXE）方可生效**；纯前端改动（跟打双栏重构、全端三档护眼字号、四套主题、HUD 4/9/14/15 动态终局与双同名实例去重、67 外援与全端黑话检索）已做好 `3.0.0` 老壳 `canFocusMain` 与可选链兼容，可直接推 UI 热更生效。
- **近期核心改动（12-04）**：
  - `db9ebf7`..`060ef81`：平板副屏主机与 USB 隧道、首屏剥离 `operatorReference.json` 与切页保活、安卓 VPN 防卡爆、全端四套终端主题与桌面 HUD 扩容。
  - `d10fc7a` + `d6ac522`：上线网页广场 `05 留言板`（`/board` 共创讨论/建议投票/Bug 进度/私密工单），重构跟打双栏阶段预告与可视化转职卡，全端软件与网页新增三档护眼字号调节。
  - 双轮终审与红队盲测收口：云端全写路由单事务 `DB.batch` 原子限流、NFKC/隐形符敏感词拦截、匿名脱敏与 `private, no-store` 缓存隔离、R2 删图故障保 `media_objects` 索引、广场首屏剥离 211KB `data-encyclopedia`、四处 Boss 同名双卡伤害统一、安卓 `?overlay=1` 后台不断流及四主题窄窗精修。
- **未完成项 / 留档方案 / 下次接续第一步**：
  1. **待拍板线上部署与热更**：确认后执行 `cloudflare/` 双 Worker 部署（`prts-stronghold-api` + `prts-stronghold-plaza`），并按需推送 `3.1.0` 测试热更或重打 `3.0.1` 双端新底壳替换夸克网盘（阿里云顺手充 ¥10~¥20 消除深圳旧桶 `¥ -0.01` 欠费）。
  2. **ICP 备案既定路线（路径 B）与续费提醒**：保留 `prts325.top`，待 60 天转出锁到期（**`2027-01-30`**）转入国内完成 ICP 备案并切 EdgeOne 大陆加速区；腾讯云 EdgeOne 个人版（**`2027-01-03` 到期**）提前续费防断流；`self-retrospective` 当前 `iteration_count = 3`。
  3. **留档（严控省网排查结论 & 下代底壳 OSS 兜底）**：福建移动对未备案境外域实施 DNS 污染（`127.0.0.1`）+ TLS SNI `RST`，同网下阿里云杭州 OSS（`198 ms / HTTP 200`）直通；下次重打底壳时顺手将杭州 OSS 纳入三端 `manifest.json` 第三跳回退链。
  4. **可选增强（低优）**：EdgeOne 规则引擎加回源头 `X-PRTS-EO-Secret` 配合 Cloudflare `EO_ORIGIN_SECRET` 细分同节点小时级 IP 限流。
