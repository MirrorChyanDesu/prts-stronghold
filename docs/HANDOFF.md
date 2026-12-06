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

- **最后更新**：2026-12-06 16:52（上线 V2.1 六层阵容适配评分与多核修正引擎并通过 30 局对抗盲测 + 100 局随机压力复测；**仅推唯一活跃测试端 `3.1.2-p6`**，公开版 `3.0.x` 未动）
- **同步基线提交**：`origin/main` 实时同步（公开版 `v3.0.1` 底壳仍基于 `734756a` + `3.0.1-p1`；测试版 `3.1.2` 底壳 `release/test-3.1.2/*.exe` 已含 `shopUiVisible` 四锚点显隐检测、局前 `本局禁用干员` 混合识图引擎及新版 Python Worker，配合 `3.1.2-p6` UI 热更运行最新 V2.1 评分引擎）
- **最新验证结果**：`npm test` 全绿（`tsc --noEmit` + TS `297/297` + Node `173/173` + Python `77/77`）+ 三端构建（`build:telemetry → build:plaza → build`）通过 + 97 套真实阵容（57 线上序列 I + 40 本地）× 30 局盲测 & 100 局随机压测（伪 `100分`=0、伪 `Optimal`=0、`暴躁铁皮` 误杀=0、备注误判=0、赛前 `[⊞]`→`300` 确定性跳分 `0/9,700`、摘要 `>48` 字 `0/19,400`）+ 真窗看图验收通过
- **线上生产实时态**：
  - **公网边缘接入（腾讯云 EdgeOne 个人版 · 异构双云主通道）**：站点 `prts325.top`（`zone-3y5o21bm0ljp` · 有效期至 `2027-01-03` · 自动续费已关 · **5 GB/天 全站流量封顶策略**），Cloudflare DNS 灰云 CNAME 接入 `plaza / api / cdn.prts325.top` → `*.eo.dnse0.com`。
  - **后端 API & 异构保底源站**：`prts-stronghold-api`（现网 Version `61b18e03-0df1-4cd1-a0fd-3eb6b2b3b39a`）。
  - **网页广场**：`https://plaza.prts325.top`（现网 Version **`8c99a856-f22b-4295-869d-4c6eab390ce5`**，已上线 `v301-hotupdate-cutoff-v2` 公告明确 `v3.0.0` 为最后一版热更、后续热更仅推 `v3.0.1`）。
  - **阿里云 OSS 国内镜像桶（热更加速主源）**：仅保留 `prts-stronghold-hot.oss-cn-hangzhou.aliyuncs.com`（仅 `releases/*` 匿名只读）；历史退役通道及旧测试补丁 `hot-312-p1..p5` 均已清空。
  - **D1 阵容库（`prts-stronghold-db`）**：序列 I 共 **57 套**可见线上阵容（50 官方 + 7 社区）+ 序列 0 历史 40 套；线上工单与留言均已回复归档无积压。
  - **KV + OSS `stable` 热更现网（仅保留 `3.1.2` 唯一活跃测试端，双源实包 `size + sha256 + origin=kv` 已验通）**：
    - `stronghold/win`：`3.0.0` → `3.0.0-p9`（`hot-300-p9-w`）｜ `3.0.1` → `3.0.1-p1`（`hot-301-p1-w`）｜ `3.1.2` → **`3.1.2-p6`**（`hot-312-p6-w`）
    - `stronghold/android`：`3.0.0` → `3.0.0-p7`（`hot-300-p7-a`）｜ `3.0.1` → `3.0.1-p1`（`hot-301-p1-a`）
    - `telemetry/win`：`3.0.0` → `3.0.0-p7`（`hot-300-p8-lite-w`）｜ `3.1.2` → **`3.1.2-p6`**（`hot-312-p6-lite-w`）
    - `telemetry/android`：`3.0.0` → `3.0.0-p6`（`hot-300-p7-lite-a3`）
  - **本机测试底壳与公开安装包状态**：本机仅保留 `release/test-3.1.2/`（`PRTS-Stronghold-Full-3.1.2-Win64.exe` 与 `PRTS-Stronghold-Lite-3.1.2-Win64.exe` 启动后自动热更至 `3.1.2-p6`）；公开 GitHub Release `v3.0.1` 保持不变，**未获用户明确放量指令前一律只推 `3.1.2` 测试通道**。
- **近期核心改动（12-05 ~ 12-06）**：
  - `379bd4c`..`30f346e`：校准商店右起槽位 `5 - slot`、阶段目标收敛、退役清空 `3.1.0`/`3.1.1` 旧测试通道、新增 C# v2 四锚点 `shopUiVisible` 实时显隐检测与四端 × 四主题 × 大字号闭环。
  - `3ef7e0c`：打通双阶段「`本局禁用干员`」采集同步（局前 `1/3` 盟约徽章 ZNCC + 六边形阶位混合识图与滚动累加 + 局内 `300` 包真值导出 + 四端默认折叠禁选栏与全 142 干员弹窗）。
  - 最新（本次提交）：落地 V2.1 六层无重复阵容适配评分引擎——修复多核干员（`复奏`/`烛煌`等）`.find()→.every()` 与森蚺策略赠予单位（`“暴躁铁皮”`）误杀；补回被截断的 `[刚需]` 盟约与高阶/标题副引擎、隔离结构化装备与备注分支文案检测 `变形同构体` 转职底材移除、兜底 `criticalOperators=[]` 与终盘战损/人数死锁，实现赛前盟约总览与局内 `300` 包确定性零跳分及 `≤48` 字紧凑摘要。
- **未完成项 / 代码与线上差异 / 下次接续第一步**：
  1. **实局验收 `3.1.2` 测试端（`release/test-3.1.2/*.exe` + `3.1.2-p6`）**：包含商店 UI 显隐自动联动、双阶段本局禁用干员识图/`300` 包同步与 V2.1 阵容适配评分；待用户实局测稳后听候是否同步更新公网网页广场 `plaza` 或公开版 `3.0.1`。
  2. **人工网盘与阿里云消欠费**：按需上传 `release/quark-3.0.1/` 至夸克网盘及内测群；顺手结清阿里云历史 `¥ -0.01` 欠费。
  3. **ICP 备案既定路线（路径 B）与续费提醒**：待 `2027-01-30` 转入国内完成 `prts325.top` ICP 备案；EdgeOne 个人版 `2027-01-03` 到期前续费；`self-retrospective` 当前 `iteration_count = 4`。
