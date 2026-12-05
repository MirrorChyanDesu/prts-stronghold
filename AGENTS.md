# PRTS Stronghold 仓库协作与自动提交规范

## 1. Git 自动提交与推送

- 在本仓库完成代码或文档改动，并通过对应验证（涉及源码改动至少运行 `npm test`）后，**自动整理 Git 提交并推送到 `origin/main`**，无需每次另行确认。
- 提交说明沿用仓库风格（Conventional Commits + 中文摘要，如 `feat(report): ...`、`fix(app): ...`、`refactor(app): ...`、`docs(readme): ...`）。
- **禁止自动执行的操作**：
  - 严禁提交或推送任何构建产物（`dist/`、`work/`、`release/`、`.exe`、`.apk`）、签名密钥（`.jks`、`.p12`、`.pfx`、`.clixml`）、真实对局战报 JSON、玩家名、网络地址或原始抓包。
  - 未获用户明确指示时，不创建 Git 标签（`git tag`）、不发布 GitHub Release、不执行强推（`git push --force`）。

## 2. 单主线双产品架构约定

- 本仓库以 **`main` 为唯一开发主线**，日常开发、修复与实局验证优先在主线完成；不重新引入 Git 子模块或长期平行分支。
- 产品品牌、图标、应用 ID、签名路径与导出署名集中在 `products/`：
  - `products/stronghold/`（默认主线）：PRTS Stronghold 完整版，战报导出前缀 `PRTS战报`，Android 相册 `Pictures/PRTS`，沿用 `com.prts.stronghold` / `com.prts.stronghold.mobile`。
  - `products/telemetry/`（独立纯净版 · A 模式）：卫戍战报仪 · Stronghold Telemetry，仅保留战报与 Boss 路线参照，剥离攻略图与桌面盟约 OCR，使用 `com.stronghold.telemetry` 与独立签名。
- 共享战报代码（前端、Electron、Android Java）必须通过 `src/brand/productBrand.ts`、`products/<id>/product.json` 或 Android 资源读取品牌与路径，**禁止在共享源码中硬编码单一产品名称**；切换构建产品（`-Product stronghold | telemetry`）不得弄脏工作区已跟踪文件。

## 3. 跨设备接续与上下班口令

- **双机规则同步**：通用协作规则与技能统一沉淀在本仓库 `AGENTS.md` 与 `.agents/skills/`，随 `origin/main` 自动双向同步（本机全局 `GEMINI.md` 仅允许存放单机专属模型/算力调度规则，无单机特例的设备保持留空）；里程碑或换机收工前同步覆写 [docs/HANDOFF.md](docs/HANDOFF.md) 精简快照并推送。
- **快捷口令「上班」**：执行 `git fetch origin && git status --short`，工作区干净则 `git pull --ff-only origin main`（有未提交改动或并发施工先汇报不强覆盖），**拉取后重读**最新 `AGENTS.md`、`.agents/skills/`、[docs/HANDOFF.md](docs/HANDOFF.md) 与 `git log -n 10 --oneline`，输出 ≤5 行接续简报待拍板。
- **快捷口令「下班」**：先核对后台任务与并发会话防误提交（严禁盲目 `git add -A`），有源码改动时跑完 `npm test` 与三端构建（`build:telemetry → build:plaza → build`，`dist/` 留 `stronghold`），覆写精简版 [docs/HANDOFF.md](docs/HANDOFF.md) 快照（含线上服务/热更/底壳与代码差异及下一步），推送 `origin/main` 并返回 commit hash 与 3 行摘要。

## 4. 数据、多模型分流、热更与线上同步铁律

- **赛季数据与干员入库闭环**：向 `seasonCatalog`/`prtsAvatars` 新增或更新赛季数据时，须以最新解包表全量校准干员与首领 DPS 棋子映射（拦截 DIY 撞号，自选外援不绑定单一本位等级），并闭环核验四件套（`public/assets/avatars/` 本地头像 + `--include-assets`、`operatorReference.json` 技能天赋、双端卡片角标、拼音/俗称单测）；删改图片或存储结构前必先全局检索全端引用与配额上限（大图进 IndexedDB/R2，严禁以 dataURL 塞入 `localStorage`）。
- **多模型严分流与真窗看图验收**：跨 `> 3` 文件排查必先派只读侦察摸清上下游调用链；若本机 `GEMINI.md` 配置了单机子智能体模型映射则优先按本机规则调度，否则默认数据脚本/后端/打包交 `Astra`、React/CSS 前端交 `Hydrogen` 按白名单串行施工（遇契约冲突或越界必 `STOP & REPORT` 停笔上报）；UI/图标优先复用仓库已有图鉴静态资产（严禁手绘替代已有图标）；凡涉及 UI 交互、Canvas 导出或长文/空状态边界，必须在 `1440×900` & `1024×700` 真窗按首次用户路径实测并**逐张看图验收**。
- **阿里云 OSS + Cloudflare KV 双源热更与底壳边界**：旧版底壳（含早期测试壳 `3.1.0` / `3.1.1`）已全部退役清空，现行**双层 `3.x` 通道**（唯一测试端 **`3.1.2`** 验证通过自动推 `stronghold/win` & `telemetry/win` → `3.0.0` / `3.0.1` 公开端须用户明确放量）；**UI 热更仅替换前端渲染层 `dist/`，凡改 `electron/*.cjs` 主进程或安卓原生白名单/CSP 必重打底壳，严禁拿推 UI 热更解决底层断连**；发包严格遵循 `.agents/skills/prts-kv-hotupdate`（保留非目标通道 `uiByNative`、新 URL 避 `immutable` 缓存、带齐基线 `9c42bbf` 缺失 `--include-assets`、默认传 `--mirror-url-base` 同步阿里云杭州 OSS 优先下载并留 KV `ui.url` 兼容老壳、双源实包验 `size + sha256 + origin=kv`），推包验通后清理 `work/hot-patches/` 并更新 `docs/HANDOFF.md` 推送 `origin/main`。
- **线上边缘、网络排障与 D1 增量同步**：现网为**腾讯云 EdgeOne 亚太主通道（`origin-*.prts325.top` 回源）+ Cloudflare（`.ggff.net` 异构保底，禁作新数据持久化 URL）**；网页 HTML 路由须配 `public, max-age=0, s-maxage=300, stale-while-revalidate=600` 命中边缘缓存（禁 `no-cache` 致回源双跳），真实 IP 仅在校验 `EO_ORIGIN_SECRET` 后采信 `EO-Connecting-IP`，云套餐须关自动续费/增值项并设日流量封顶熔断；用户断连按「本地代理残留 vs 线路重置 vs 严控省网未备案拦截（DNS 污染 `127.0.0.1` + TLS SNI `RST`）」分诊，安卓黑盒断连直接发独立零隐私诊断包（`scripts/build-android-netdiag.ps1` → `release/PRTS-NetDiag-Android.apk`）一键取证；多层重试须封顶总超时且外层 `AbortSignal` 不得掐死内层回退，非幂等 `POST` 禁超时盲重发；**直写生产 D1 同步表时 `updated_at` 必由 SQL 服务端 `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')` 生成，验收必实测带 `?since=` 的增量接口**（周期迁阵见 `.agents/skills/skland-import`）。

## 5. UI 交互、性能、Canvas 与本机环境

- **控件与聚焦偏好**：多维带图标筛选一律用图文侧边抽屉替代原生 `<select>`，跨分类看子项用一屏居中弹窗，词条对比高亮核心数值与质变差值并剔除无增量小卡；短选区干员列表优先正方形头像（悬停看名），含输入/勾选的编辑侧栏禁用 `useDragScroll` 且 `textarea` 设 `resize: none`，展示字段须与核心开关（如 `strictCoreOnly`/变形同构体状态）同源联动。
- **切页保活与性能防坑**：100+ 条目图鉴页须按需挂载并用 `hidden` 保活（跳过隐藏期重绘）+ `React.memo` 卡片 + 图片 `loading="lazy" decoding="async"`，对 `flex/grid` 容器配 `[hidden] { display: none !important; }`；网页端大体积词典分包（如 `data-opref`/`data-encyclopedia`）严禁进入首屏 `modulepreload`，须按需加载。
- **Canvas 导出与静态图规范**：一图流及持久化缩略图须按 `2× HiDPI`（配额内保画质、超限降档）绘制，禁用 `…` 截断并清洗 `【推导】` 等内部前缀；每次 `fillText` 前显式重置 `fillStyle`，关键词匹配图标按词长降序消费语料以防子串误命中。
- **实景叠加与本机环境**：实景底图叠加层须兼顾亮底（沙地/白雪）与暗底可读性（深色投影描边）且上层命中块透传悬停态；Windows 下文本检索用 `Select-String`/`git grep`（本机无 `rg`），联网走 `curl.exe -4`，向 `node -e` 传 JSON 走 stdin 管道或临时文件（禁命令行参数传引号）；Node 调 `electron.exe` 离屏截图须清除 `ELECTRON_RUN_AS_NODE`、开 `offscreen: true` + `Start-Process -Wait` 且窗高 `≤ 900px`。
