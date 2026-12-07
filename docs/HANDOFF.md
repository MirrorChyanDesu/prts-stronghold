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

## 3. 上下班与换机操作手册

### 3.1 快捷口令「上班」（换机开干 / 新开主会话）

1. **安全同步远端**：执行 `git fetch origin && git status --short`。若工作区干净，直接执行 `git pull --ff-only origin main`；若存在未提交改动或检测到并发会话施工，先汇报现状不强覆盖。
2. **重读最新规则与现状**：在 `git pull` 之后**必须重新读取**最新 [AGENTS.md](../AGENTS.md)、扫描 `.agents/skills/` 清单、阅读下方 §4 快照与 `git log -n 10 --oneline`，确保双机最新规则与技能 100% 生效。
3. **本机条件核对**：若 `package-lock.json` 有变动先跑 `npm install`；若本轮需执行 OSS/KV/D1/Worker 部署，核对仓外 `work/secrets/` 是否齐备（`hot-update-ed25519.pem`、`aliyun-oss.json`、`cloudflare-admin-token.txt`、`cloudflare-api-token.txt`、`aliyun-dm-access-key-id.txt`、`aliyun-dm-access-key-secret.txt`、`code-pepper.txt`、`ip-secret.txt`，均不入 Git）。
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

- **最后更新**：2026-12-07 10:05（家里电脑收工归档：公开端 `stronghold/win` 与 `stronghold/android` 已放量 **`3.0.1-p3`** 双源热更，网页广场 `plaza.prts325.top` 已同步上线 `d42b8af8`，公告与热更说明均严格未透露新底壳信息；已完成第 6 轮复盘与规则库瘦身专场）
- **同步基线提交**：`origin/main` 实时同步（代码基线 `891e2fb`；公开版 `v3.0.1` 底壳基于 `734756a` + **`3.0.1-p3`** 热更；测试版长青底壳 `release/test-3.1.2/` 配合 **`3.1.2-p14`** 运行）
- **最新验证结果**：`npm test` 全绿（`tsc --noEmit` + TS `328/328` 含 `V3_1_1` 转职配方与序列隔离单测 + Node `176/176` + Python `83/83`）+ 三端构建（`build:telemetry → build:plaza → build`，`dist/` 留 `stronghold`）通过
- **线上生产实时态**：
  - **公网边缘接入（腾讯云 EdgeOne 个人版 · 异构双云主通道）**：站点 `prts325.top`（`zone-3y5o21bm0ljp` · 有效期至 `2027-01-03` · 自动续费已关 · **5 GB/天 全站流量封顶策略**），Cloudflare DNS 灰云 CNAME 接入 `plaza / api / cdn.prts325.top` → `*.eo.dnse0.com`。
  - **后端 API & 网页广场**：`prts-stronghold-api`（Version `61b18e03-0df1-4cd1-a0fd-3eb6b2b3b39a`）；`https://plaza.prts325.top`（现网 Version **`d42b8af8-6f6b-4f78-9843-4a1020c4d66e`**，已同步上线序列隔离、`V3_1_1` 转职校准、小米 `MiSansVF` 字体与四套主题鲜明图表，保留原 `v3.0.1` 站点公告）。
  - **阿里云 OSS 国内镜像桶（热更加速主源）**：`prts-stronghold-hot.oss-cn-hangzhou.aliyuncs.com`（仅 `releases/*` 匿名只读）；旧测试补丁 `hot-312-p1..p13` 已从 KV 清空。
  - **D1 阵容库（`prts-stronghold-db`）**：序列 I 共 **57 套**可见线上阵容（50 官方 + 7 社区）+ 序列 0 历史 40 套。
  - **KV + OSS `stable` 热更现网（双源实包 `size + sha256 + origin=kv` 已全量验通）**：
    - `stronghold/win`：`3.0.0` → `3.0.0-p9`（`hot-300-p9-w`）｜ `3.0.1` → **`3.0.1-p3`**（`hot-301-p3-w`，`6,881,686 B`，SHA-256 `c0438659...`）｜ `3.1.2` → **`3.1.2-p14`**（`hot-312-p14-w`，`6,881,686 B`，SHA-256 `c0438659...`）
    - `stronghold/android`：`3.0.0` → `3.0.0-p7`（`hot-300-p7-a`）｜ `3.0.1` → **`3.0.1-p3`**（`hot-301-p3-a`，`6,881,686 B`，SHA-256 `c0438659...`）
    - `telemetry/win`：`3.0.0` → `3.0.0-p7`（`hot-300-p8-lite-w`）｜ `3.1.2` → **`3.1.2-p14`**（`hot-312-p14-lite-w`，`6,505,554 B`，SHA-256 `70f9ae94...`）
    - `telemetry/android`：`3.0.0` → `3.0.0-p6`（`hot-300-p7-lite-a3`）
  - **本机长青测试底壳（`release/test-3.1.2/`）**：`PRTS-Stronghold-Full-3.1.2-Win64.exe`（SHA-256 `1374e054...`）与 `PRTS-Stronghold-Lite-3.1.2-Win64.exe`（SHA-256 `e3ccc1af...`）。
- **近期核心改动（12-06 ~ 12-07）**：
  - `556c2c3`：全站/全端字体统一切换为小米 `MiSansVF`（56 子集分片），重构四套终端主题下战报面板图表与「导出战报文档」预览/2× PNG/离线 HTML 鲜明配色同步。
  - `19f8ee3` → `82157c4`：连续完成 6 轮独立全链路真机离屏盲测与 174 项缺陷修复（详见 [MORNING_BLIND_QA_REPORT.md](MORNING_BLIND_QA_REPORT.md)）。
  - `891e2fb`：全端严格隔离「序列 I」与「序列 0」阵容池并默认仅展示序列 I（选阵栏独立序列切换并联动来源、修复 MuMu 抽屉/安卓首屏/无线副屏/广场首页与分享码跨序列混排），全量按 `V3_1_1` 解包表校准 18 项盟约转职合成白嫖干员与配方文案，并已随 **`3.0.1-p3`** 与网页广场全量放量。
- **未完成项 / 代码与底壳差异 / 下次接续第一步**：
  1. **换机公司电脑首检与待发包原生能力积压**：公司电脑若首次执行双源热更须补齐仓外 `work/secrets/aliyun-oss.json`（及按需本地打一份 `3.1.2` 测试壳以拉取线上 `3.1.2-p14`）；PC 商店精准描框悬浮层、全自动禁选 OCR 零按键轮询、热更槽覆盖 `covenant_ocr_calibration.json`、系统托盘最小化提示及 Python 首领分阶段遥测等原生能力目前仅在 `3.1.2` 测试壳生效，待后续规划下一版正式安装包时统一释放；工单 `tk-cbb2d0d8adf7` 已由 `3.0.1-p3` 解决，可在后台标记「已解决」。
  2. **人工网盘与阿里云消欠费**：按需维护夸克网盘安装包；顺手结清阿里云历史 `¥ -0.01` 欠费。
  3. **ICP 备案既定路线（路径 B）与续费提醒**：待 `2027-01-30` 转入国内完成 `prts325.top` ICP 备案；EdgeOne 个人版 `2027-01-03` 到期前续费；`self-retrospective` 当前 `iteration_count = 6`（已完成第 6 轮复盘与规则库瘦身专场，下次瘦身专场顺延至 `12`）。
