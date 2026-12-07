# PRTS Stronghold · 双端 HUD 2.0（顶边极薄丝带 + 左侧 4 队友伴生条 + 完整侧栏）定型设计与实装拆单

> 本文档由 `06｜需求预演 & 产品想法` 经 9 轮实机坐标测量与 HTML 交互原型验证定型归档（v9 已获用户拍板），供 `01｜总控 & 四端客户端` 按下方文件白名单与双通道边界直接实装。

---

## 1. 实机 16:9 画面安全空档基准（1920×1080 归一化）

1. **原版顶中遮挡禁区**：`x: 26% ~ 74%, y: 4.8% ~ 18%` 为游戏原生「回合 / 休息一下 / 生命值 / 整排圆形盟约徽章」密集区，常驻大面板落在此处必挡核心信息。
2. **已验证的零冲突安全泊位**：
   - **极顶边丝带位（方案 B · 已拍板默认 `顶中`）**：贴死 `y = 0`（PC 高 `27~28px` / 手机 `24~26dp`），完全悬于原生顶中回合血量区上方，另支持 `顶右 / 顶左` 切换；**严禁低延迟 Hover 自动炸开大面板**（防止拖拽干员上高台扫过顶部误触），必须点击右侧 `阵容/详情 ▾`（手机 `阵容/换阵 ▾`）才展开，且左键按住拖拽期间强制 Ghost 全穿透（`opacity: 0.34, pointer-events: none`）。
   - **左侧 4 队友伴生条位（已拍板默认 `极简半透风`）**：紧贴游戏原生左侧 4 队友头像（`x: 1.4% ~ 6.7%, y: 22% ~ 63%`）右侧纯水面带（`x: 7.0% ~ 18.5%, y: 22% ~ 63%`），`100%` 鼠标/触控穿透。
   - **顶右山体空档**（`x: 74.6% ~ 87.2%, y: 2.6% ~ 18%`）与**左下湖水泊位**（`x: 1.2% ~ 32%, y: 74.6% ~ 98.4%`）：作为 `顶右` 停靠与商店避让安全参考边界。

---

## 2. 已拍板核心交互定型（v9）

### 2.1 极顶边丝带与 `[左标:自动 ▾]` 下拉直选菜单
- **默认停靠**：**`顶中`（`y = 0, center`）**，保留 `顶右 / 顶左` 可切换能力。
- **丝带内元素**：`[PRTS]` + `[◀ R08·4本 ▶]`（无抓包可手动切回合）+ 当前阵容标题 + 本回合重点拿牌干员微缩头像芯片（PC 3 枚 / 手机 2 枚）+ **`[左标:自动 ▾]`** + `[⊕描框]`（仅 PC `gameOverlay` 可用时显示）+ **`[阵容/详情 ▾]`**（手机 `[阵容/换阵 ▾]`）。
- **`[左标:自动 ▾]` 下拉直选交互（v9 拍板修正，替代盲点循环）**：
  - 点击 `[左标:... ▾]` 后，**在按钮正下方弹出紧凑五项直选菜单**（`min-width: ~158px`，`顶右` 停靠时右对齐防出界）：
    1. **`自动跟随`**（随阶段切换 · 默认）
    2. **`锁定盟约`**（常驻本数 + 盟约）
    3. **`锁定漏兜`**（常驻漏怪 + 兜底）
    4. **`锁定 DPS`**（常驻首领伤害条）
    5. **`关闭左标`**（隐藏左侧伴生条）
  - **互斥与自动收起**：点击任一选项立即生效并自动收起菜单；点击战场空白区、按 `Esc`、展开 `阵容/详情 ▾` 或按住左键拖拽干员时均自动收起菜单。

### 2.2 左侧 4 队友阶段自适应伴生条（默认 `极简半透风`）
- **已拍板默认视觉**：**`极简半透风`**（左侧主题色竖条导引 + 向右渐隐暗底 `linear-gradient(90deg, rgba(7,12,20,0.72) 0%, rgba(7,12,20,0.18) 92%, transparent 100%)` + 文字阴影，最大化保留水面通透感；设置中可选保留 `磨砂卡片风`）。
- **随对局阶段自动切换（当 `左标 = 自动跟随` 时）**：
  1. **备战期** → **`本数 + 激活盟约`**（复用 `report.lineups[seat].shopLevel` + `visibleSeatCovenants` 真实提取盟约图标 `/assets/bonds/<slug>.png`，撞车盟约高亮提醒）；
  2. **交战 / 结算期** → **`实时漏兜条`**（复用 `buildHudLeakData`，漏怪红警底 `-N` / 兜底绿条 `+N` / 零漏稳守）；
  3. **R14+ 首领战** → **FFXIV ACT 风格 `4 人实时 DPS 占比条`**（复用 `buildHudBossTeamData` + `formatHudCnNumber` 中文 `万/亿` 同源口径）；
  4. **无抓包 / 单人局** → 自动隐退不占画面。
- **唯一待实局核对微调点（不阻塞主框架开工）**：实局联机核对 1~2 把左侧原生 4 头像在**同血量并列时的排序规则（席位序/入场序）与淘汰后是否固定沉底**，将排序比较器抽出为独立纯函数（如 `sortCompanionSeatsToMatchNativeHud(seats)`）以便一行校准。

### 2.3 双端完整展开卡 / 手机侧边抽屉（零删减 5 页签 + 一键换阵）
- **手机端三层闭环**：
  1. **常态零干扰层**：顶边 `24~26dp` 原生丝带 + 左侧 4 队友纯穿透原生 `wrap_content` 伴生条（严格 `FLAG_NOT_TOUCHABLE | FLAG_NOT_FOCUSABLE`，防 Android 12+ `block_untrusted_touches`）。
  2. **双入口秒呼出 & 点空白收起**：点顶边丝带 `阵容/换阵 ▾`，或从屏幕右缘 **`6dp` 隐形滑条** 左划/点击呼出（设置保留老用户「经典 `48dp` 悬浮球」兼容开关）；**点左侧游戏空白区立即收起**。
  3. **抽屉顶栏与 5 页签**：左上金色 **`「当前阵容 ⇄ 换阵」`** 胶囊（搜索框自动切换 `PRTSOverlay.setFocusable(true/false)` 唤起输入法 + 序列 I 列表 + `📷 扫盟约`，切阵实时同步顶边丝带与商店描框）；右上 **`⤢ 宽窗`（`47% ↔ 74%`）** + **`100% / 86% / 72%` 透明度** + 主题切换 + 收起；下方直出 **`本回合跟打 / 完整阵容(打卡✓★) / 出装 / 站位·全程 / 漏兜·DPS`** 五页签。
- **PC 端全宽齐平 PRTS 工业战术终端展开面板**：点击顶边丝带 `阵容/详情 ▾` 在丝带正下方齐平展开全宽面板（Full `660px` / Lite `560px`，顶栏丝带与下方展开卡左右 100% 齐平无 T 字悬空缺口，沿用 `2px` 锐角 + `3px` 主题色左边框工业视觉），单行整合 `当前阵容 · ⇄ 换阵`（双列内联换阵器）与单行次级栏（左侧 5 页签 + 右侧终端微控），配备 8 格横排干员卡（点击打卡 `+ → ✓ → ★` 实时联动 `shopTargetStore` 商店 5 档穿透描框）、双列出装合成公式、左高台地面 + 右 `R01~R15` 全程双栏站位、原汁原味 2×2 四席漏兜与 MMO 首领 DPS 榜（全端严走 `closure / protocol / ursus / endfield` 四套终端主题变量）。

---

## 3. `06 → 01` 实装状态与文件白名单规格单（已面向 `3.1.2+` 新底壳一站式落地）

> **实装归档状态（2026-12-07）**：按用户最终拍板口径（**仅面向 `3.1.2+` 新底壳一站式完整实装，不向 `3.0.1` 老底壳拆包放量**），下方包 A + 包 B 已在 `01｜总控 & 四端客户端` 一次性合并实装并通过四套主题独立真窗盲测验收（Windows `3.1.2` 双端测试便携 EXE + Android `3.1.2` 新测试 APK）。
>
> **门控与保密铁律（见 `AGENTS.md` §4）**：共享前端入口保留基础能力位判空（如 `typeof window.electronAPI?.hud?.setDock === 'function'`、`typeof window.PRTSOverlay?.getHudPrefsJson === 'function'`），确保 `3.0.1` 老底壳零回归，且 `3.0.1` 公开热更 `notes` 严禁提及未发新底壳特性。

### 包 A：`[前端热更可先行项 · 兼容 3.0.1-pX 与 3.1.2]`（纯前端层）
1. **Android 悬浮抽屉 WebView 升级（`?mobile=1&overlay=1`）**：
   - 在抽屉顶栏实装金色 **`「当前阵容 ⇄ 换阵」`** 内联换阵面板（搜索聚焦联动 `window.PRTSOverlay?.setFocusable(true/false)` + 活跃 `seq1` 阵容切换 + `📷 扫盟约` `window.PRTSScan?.start()` + 切阵同步 `window.PRTSOverlay?.updateStripV2(...)`）。
   - 将悬浮态 `跟进` 与实时 `战报`（`window.PRTSCapture.getState()`）整合为 **`本回合跟打 / 完整阵容(✓★) / 出装 / 站位·全程 / 漏兜·DPS`** 5 页签直切，补齐抽屉内四主题与三档字号快捷入口。
2. **PC `HudStripApp.tsx` 内容层升级（兼容 `3.0.1` 既有窗口尺寸与 `3.1.2` 动态高度）**：
   - 补齐展开态金色 **`「当前阵容 ⇄ 换阵」`** 内联切换（实时写回跟打攻略与 `shopTargetStore`）及 5 页签/紧凑四席漏兜与首领 DPS 同源视图。
   - 在检测到新底壳能力位时启用 `28px` 极顶边丝带模式、`[左标:自动 ▾]` 五项下拉直选菜单（展开时经 `setContentHeight` 动态撑开至 `~190px`，收起恢复 `28~32px`）及全宽齐平 `660px`（Full）/ `560px`（Lite）PRTS 工业战术终端展开面板；在 `3.0.1` 老壳上保持原有安全高度区间不裁切、不报错。
- **包 A 文件白名单**：
  - `src/mobile/MobileApp.tsx`
  - `src/mobile/MobileGuide.tsx`
  - `src/mobile/mobile.css`
  - `src/desktop/HudStripApp.tsx`
  - `src/desktop/hudTelemetryViewModel.ts`（抽离四席伴生条同源数据构造函数与 `sortCompanionSeatsToMatchNativeHud` 排序纯函数 + 单测）
  - `src/desktop/battleReports.css` / `src/desktop/desktop.css`

### 包 B：`[涉原生底壳项 · 仅 3.1.2 测试端 & 新版 Android APK]`
1. **Windows `3.1.2` 主进程与穿透叠加层**：
   - `electron/hud-overlay.cjs` + `electron/preload.cjs`：新增顶边停靠 IPC（如 `setDock('center' | 'right' | 'left')`，默认 `center` 贴 `y = workArea.y`），放宽 `BrowserWindow` `maxHeight`（`360 → 480`）与 `setContentHeight` 上限以容纳 `[左标 ▾]` 下拉菜单与 `394×440px` 展开战术卡；确保持续暴露左键按住拖拽态供顶边丝带进入 Ghost 全穿透。
   - **`electron/game-overlay.cjs` 关键门禁放行（第 `1821` 行 `computeGameOverlayShouldShow`）**：解除 `viewport.shopUiVisible === false` 时直接隐藏整个 `game-overlay` 窗口的硬限制——改为当「商店可见 **或** 左侧伴生条处于激活态（非单人/非关闭）」时保持穿透窗可见；由前端 `src/desktop/GameOverlayApp.tsx` 根据 `envelope.viewport?.shopUiVisible` 独立控制 `.go-shop-layer` 显隐，并在 `.go-board-layer`（`x: 7.0% ~ 18.5%, y: 22% ~ 63%`，共享 `goScale` 视口追踪与黑边裁剪）渲染 **极简半透风** 左侧 4 队友阶段伴生条，左键拖拽（`envelope.dragging`）时同步 Ghost 半透淡出。
2. **Android 新底壳原生悬浮层**：
   - `android/src/com/prts/stronghold/mobile/OverlayService.java` + `GuideWebView.java`：
     - 将经典厚迷你条升级为 `y = 0` 贴顶 **`24~26dp` 极薄原生丝带**（默认 `顶中`）+ 原生锚定 **`[左标:自动 ▾]` 五项轻量 `PopupWindow`/下拉卡片**；
     - 新增独立 **`wrap_content` + `FLAG_NOT_TOUCHABLE | FLAG_NOT_FOCUSABLE`** 左侧 4 队友极简半透原生伴生条 View（随 `BattleCaptureState` 阶段实时刷新盟约/漏兜/DPS，单人或无包自动 `GONE`）；
     - 新增屏幕右缘 **`6dp` 隐形滑条** 呼出抽屉（保留经典 `48dp` 悬浮球兼容开关）、抽屉外点击自动收起（`FLAG_WATCH_OUTSIDE_TOUCH` / 轻量遮罩回调）以及 `47% ↔ 74%` 宽窄窗桥接。
- **包 B 额外文件白名单**：
  - `electron/hud-overlay.cjs`
  - `electron/game-overlay.cjs`
  - `electron/preload.cjs`
  - `src/desktop/GameOverlayApp.tsx`
  - `src/desktop/shopTargetStore.ts`（如需扩展 `gameOverlay` 伴生条状态同步载荷）
  - `android/src/com/prts/stronghold/mobile/OverlayService.java`
  - `android/src/com/prts/stronghold/mobile/GuideWebView.java`
