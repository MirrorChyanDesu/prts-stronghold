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

- **最后更新**：2026-12-03 18:25（收工交接快照：EdgeOne 加速、独立诊断包、第 3 轮复盘、`v3.0.0` GitHub Release、可露希尔 README 与 `3.0.0-p5` / `3.1.0-p8` 双源热更全部闭环）
- **同步基线提交**：`8941cdf` + 本次收工交接快照（GitHub Releases 已发布并置顶 `v3.0.0` Latest，含全四端安装包 + `.sha256` + C 盘清理脚本共 9 个资产）
- **最新验证结果**：`npm test` **410/410 全绿**（`tsc --noEmit` + TS `218/218` + Node `118/118` + Python `74/74`）+ 真窗 `1440×900` / `1024×700` 双主题 & `390×844` 移动端看图验收通过 + 阿里云 OSS & CF KV 双源全通道实包 SHA-256 + `origin=kv` 闭环验收通过
- **线上生产实时态**：
  - **公网边缘接入（腾讯云 EdgeOne 个人版 · 异构双云主通道）**：站点 `prts325.top`（`zone-3y5o21bm0ljp` · 个人版 `50 GB/月 + 300 万请求/月` · 有效期至 `2027-01-03` · 自动续费已关 · **CNAME 接入 + 全球可用区不含中国大陆**），Cloudflare DNS 仅 DNS 灰云 CNAME 接入 `plaza / api / cdn.prts325.top` → `*.eo.dnse0.com`，免费 SSL 证书全自动签发部署，已开 **强制 HTTPS + HTTP/2 回源 + Gzip/Brotli + 离线缓存**，并启用 **5 GB/天 全站流量封顶策略（80% 告警 + 超限停服，零超额爆账风险）**；**未开**任何增值付费项（智能加速 / HTTP3 关闭）。
  - **后端 API & 异构保底源站**：`prts-stronghold-api`（已部署最新 Version `ee9c3b40-f021-4bad-b153-5f1851eca1bc`，含 OSS `mirrorUrls` 白名单校验与防伪造 `getClientIp`），绑定回源专用域 `origin-api.prts325.top` / `origin-cdn.prts325.top`（供 EdgeOne HTTPS + 源站 Host 回源），并保留 `api.arknightsprts.ggff.net` / `cdn.arknightsprts.ggff.net` 在 Cloudflare 独立运行，实现「腾讯云 EdgeOne（主）+ Cloudflare（备）」真异构双云容灾。
  - **网页广场**：`https://plaza.prts325.top`（经 EdgeOne 加速回源 `origin-plaza.prts325.top` → `prts-stronghold-plaza` Version `ae4a5ec4-b6af-452b-bbd8-34822344a600`，HTML 响应头 `public, max-age=0, s-maxage=300, stale-while-revalidate=600`，全站 HTML / 静态资源 / `/v1/comps/sync` / `/v1/manifest.json` 均已实测命中 `EO-Cache-Status: HIT`）。
  - **阿里云 OSS 国内镜像桶（热更加速主源）**：`prts-stronghold-hot`（华东 1 杭州 · 标准本地冗余 · 私有 ACL），精确域名 `prts-stronghold-hot.oss-cn-hangzhou.aliyuncs.com`，仅对 `releases/*` 开放匿名 HTTPS 只读；最小权限 RAM 密钥存本机 `work/secrets/aliyun-oss.json`（不入 Git）。
  - **D1 阵容库（`prts-stronghold-db`）**：序列 I（`act3autochess-v3_1_1`）共 **29 套**可见线上阵容（24 套 `@官方` 森空岛精选 + 5 套玩家共创）+ 序列 0 历史 41 套。
  - **KV + OSS `stable` 热更现网（双层 `3.x` 通道，顶层 `ui=null`）**：
    - `stronghold/win`：`3.0.0` → **`3.0.0-p5`**（`hot-300-p5`，`2,048,959 B`，`sha256=b3977b75decae1e6…`，OSS + KV 双源）｜ `3.1.0` → **`3.1.0-p8`**（`hot-3x-p10`，`2,048,959 B`，OSS + KV 双源）
    - `stronghold/android`：`3.0.0` → **`3.0.0-p5`**（`hot-300-p5-a`，`2,048,959 B`，`sha256=b3977b75decae1e6…`，OSS + KV 双源）｜ `3.1.0` → **`3.1.0-p5`**（`hot-3x-p8`）
    - `telemetry/win`：`3.0.0` → **`3.0.0-p4`**（`hot-300-p5-lite`，`1,847,005 B`，`sha256=657aea6e8c09bddc…`，OSS + KV 双源）｜ `3.1.0` → `ui=null`
    - `telemetry/android`：`3.0.0` → **`3.0.0-p4`**（`hot-300-p5-lite-a`，`1,847,005 B`，`sha256=657aea6e8c09bddc…`，OSS + KV 双源）｜ `3.1.0` → `ui=null`
  - **最新本机底壳产物（`release/`，不入 Git）**：6 枚主线底壳（基于 `23f5e19`，PC/Android Full `3.0.0`/`3.1.0` + Lite `3.0.0`，SHA-256 见 `409a534`）+ 独立轻量网络诊断包 `PRTS-NetDiag-Android.apk`（`37,259 B`，SHA-256 `e3093f8d6cb08997…`，独立包名 `com.prts.stronghold.netdiag`，仅 `INTERNET` + `ACCESS_NETWORK_STATE` 零隐私采集）。
- **近期核心改动（12-03）**：
  - `1f6f726` + `aebbc23` + `23f5e19`：修复热更 `AbortError` 误判、上线阿里云杭州 OSS 双源与 15s 停滞快切/Range 续传并放量全四端 `3.0.0`；加固 Windows 便携启动器 `scripts/windows-startup.nsh` 并重打全套 6 枚底包。
  - `4ab8990` + `8323e00`：`plaza/api/cdn.prts325.top` 零停机接入腾讯云 EdgeOne 亚太加速（回源 `origin-*.prts325.top`，保留 `.ggff.net` CF 异构保底），新增 `EO_ORIGIN_SECRET` 真实 IP 提取，并将网页广场 HTML 缓存头优化为 `s-maxage=300` 实现全站 `EO-Cache-Status: HIT`。
  - `3d5d8e3` + `3b05aa5`：新增独立零隐私 Android 网络诊断包（`tools/android-netdiag/`）并实测定位福建移动未备案双重拦截；完成第 3 轮复盘迭代（`AGENTS.md` 维持 37 行，补齐 T3 Code 日志扫描路径）。
  - `47feece` + `8941cdf`：发布 `v3.0.0` GitHub Release（Latest）并全面改版可露希尔主题 `README.md` + 39 张 2× 视觉套件；修复 `V3_1_1` 装备校准漏网与早期 `3.0.0` 防二次偏移、全四端顶栏放出「工单」入口并完成全通道双源热更（`3.1.0-p8` / `3.0.0-p5` / `3.0.0-p4`）实包验收。
- **未完成项 / 留档方案 / 下次接续第一步**：
  1. **阿里云账号充值 & 夸克网盘底包替换**：给阿里云充 ¥10~¥20 消除深圳旧 OSS 桶 `¥ -0.01` 欠费（保障 OSS + DirectMail）；将 `release/` 下 6 枚最新底包替换上传至夸克网盘（GitHub Releases 已同步发布 `v3.0.0` Latest）。
  2. **ICP 备案既定路线（路径 B）与续费提醒**：已拍板走 **路径 B**——保留 `prts325.top`（`2026-12-01` 注册于美国 Spaceship），待 60 天 ICANN 转出锁到期（**`2027-01-30`**）后转入国内实名并配合国内入门云主机完成 ICP 备案、切 EdgeOne 中国大陆加速区；腾讯云 EdgeOne 个人版自动续费已关（**`2027-01-03` 到期**，届时提前续费防断流）；`self-retrospective` 当前 `iteration_count = 3`。
  3. **留档（严控省网排查结论 & 下代底壳 OSS 防失联兜底待办，暂不急推）**：
     - **实机取证结论**：福建移动（DNS `112.5.230.54 / 211.143.147.120`）对未备案境外域实施双重拦截——`api.prts325.top` 被 DNS 污染至 `127.0.0.1 / ::1`，`plaza.prts325.top`（EdgeOne `43.159.98.113`）与 `api.arknightsprts.ggff.net`（CF）均在 TLS 握手遭 SNI `Connection reset`；同网络下国内已备案域 `prts-stronghold-hot.oss-cn-hangzhou.aliyuncs.com` 以 `198 ms / HTTP 200` 直通。受影响用户切至电信/联通卡或宽带即可立即恢复正常；普通省份电信/联通/移动不受影响。
     - **下代底壳顺手合入项**：下次因大版本或备案切域重打底壳时，顺手把 `prts-stronghold-hot.oss-cn-hangzhou.aliyuncs.com` 加入三端 `manifest.json` 第三跳回退链（仍强验本地 Ed25519 签名 + SHA-256），并按需将公开只读阵容快照同步 OSS + 放行 `GuideWebView.java` 只读 CSP，作为主域名/严控省网的永久防失联兜底。
  4. **可选增强（低优）**：如需让 `api.prts325.top` 的小时级 IP 限流精确区分同 EdgeOne 节点下的不同用户，可在 EdgeOne 规则引擎加回源头 `X-PRTS-EO-Secret` 并在 Cloudflare 配置同名 secret `EO_ORIGIN_SECRET`。
