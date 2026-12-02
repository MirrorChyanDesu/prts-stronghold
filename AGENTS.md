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

## 3. 跨设备接续同步

- 跨电脑（如家里电脑 ↔ 常用电脑）接续开发时，优先执行 `git pull --ff-only origin main` 并阅读 [docs/HANDOFF.md](docs/HANDOFF.md) 与 `git log -n 10 --oneline` 以恢复最新上下文。
- 完成重要里程碑或准备换机收工时，同步更新 `docs/HANDOFF.md` 中的「当前状态快照」并一并推送到 `origin/main`。

## 4. 干员入库、多模型分流与 KV 热更铁律

- **干员入库全链路闭环**：凡向 `seasonCatalog` / `prtsAvatars` 新增干员（含赛季更新与自选外援），必须同步核验四件套闭环：① `public/assets/avatars/` 本地头像（热更附带 `--include-assets`）；② `src/data/operatorReference.json` 的 `abilities` 技能/天赋数据（确保 `01 战术跟打` `OperatorDetails` 弹窗可点开查看）；③ `01 战术跟打` 与 `02 阵容工坊` 双端卡片角标一致；④ 搜索拼音与常用俗称单测覆盖。
- **多模型严分流与真窗烟测**：跨 `> 3` 文件排查必先派只读侦察摸清上下游调用链；数据脚本/后端/打包交 `Astra`、React/CSS 前端交 `Hydrogen` 按白名单串行施工（遇契约冲突或越界必 `STOP & REPORT` 停笔上报）；主控不重复空跑子代理已通过的全量单测，但凡涉及 UI 交互（拖拽、滚动、弹窗、`1440×900` & `1024×700` 视口）必须具备至少 1 次真实浏览器窗口运行态烟测。
- **Cloudflare KV 热更与换机交接**：旧版底壳（`2.2.0` / `2.2.3` / `2.4.0`）已停用并清空；现行采用**双层 `3.x` 通道**——**`3.1.0`（超级管理 + 测试端）→ `3.0.0`（公开四端最新版）**。**用户已授权桌面完整版改动验证通过后自动推送 `stronghold/win` `3.1.0` 测试端 KV 热更**（向 `3.0.0` 公开版放量仍须等待用户明确指令）；查询线上清单固定走 `GET /v1/manifest.json?product=<p>&platform=<pl>&channel=stable&native=<ver>`，发布前必先拉取并原样保留非目标通道 `uiByNative` 条目；严禁覆盖曾发布过的 `/releases/<tag>/*.zip` 路径（重用补丁号必传新 `--url-base` 避开边缘 `immutable` 缓存），且连续发补丁必带齐目标底壳（基线 `9c42bbf`）缺失的全部 `--include-assets` 并实包下载校验 `size + sha256 + origin=kv`；里程碑或推包后紧随更新 `docs/HANDOFF.md` 推送 `origin/main`（步骤见 `.agents/skills/prts-kv-hotupdate`）。

## 5. UI 交互偏好、性能与环境怪癖

- **控件与聚焦偏好**：多维带图标筛选（如 26 盟约）一律用图文侧边抽屉替代原生 `<select>`；跨分类查看子项（如盟约下属干员）优先用一屏居中弹窗而非强制跳页；词条对比须高亮核心数值与质变差值，剔除无信息增量的冗余视图（如小卡）。
- **切页保活与样式防坑**：100+ 条目图鉴页须按需挂载并用 `hidden` 保活（跳过隐藏期重绘）+ `React.memo` 卡片 + 图片 `loading="lazy" decoding="async"`；凡对 `display: flex/grid` 容器使用 `hidden`，必配 `[hidden] { display: none !important; }`。
- **实景叠加与本机环境**：游戏实景底图叠加层须同时校验亮底（沙地/白雪）与暗底可读性（加深色投影描边），上层命中块须透传悬停态；Windows 下网络请求走 `curl.exe -4`，Electron 离屏测帧/截图须开 `offscreen: true` + `Start-Process -Wait` 且窗口高度 `≤ 900px`。
