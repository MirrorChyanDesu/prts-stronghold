# PRTS Stronghold · R0 零 OCR 自动禁选、局内防呆微提醒与 HUD 叠层曲线 Area 面板（定型设计与实装拆单）

> 本文档由 `06｜需求预演 & 产品想法` 经实局 `8,757` 帧协议实测校验与 HTML 交互预演定型归档（v3 最终收口版：R0 精简为纯「零 OCR 自动同步本局禁选」，彻底删去怪池预警、选策推荐与地图/首领/协议号外露；局内防呆微提醒支持一键关闭/打开；HUD 展开界面新增双层 Area 叠层曲线），面向 **`3.1.2+` 新底壳（Windows + Android × 完整版 & 纯净版分层同享）**，供 `01｜总控 & 四端客户端` 直接实装。
>
> **实装重绘红线（`AGENTS.md` §3）**：仓外 HTML 仅锁定坐标泊位、状态机与视觉结构；实装必须 **100% 重绘为 PRTS 原生组件体系**（`2px` 锐角、`3px` 主题色左边框、顶底全宽齐平、桌面双列工业终端语言，严禁照搬圆角胶囊窄卡或外露协议号/尺寸规格术语，全端严走四套终端主题语义变量）。  
> **发版保密红线（`AGENTS.md` §4）**：三项能力均依赖新底壳放行/解析新增协议字段，仅面向 `3.1.2+` 新底壳落地；现网 `3.0.1` 公开热更 `notes` 严禁透露测试底壳或未生效原生能力。

---

## 1. 模块 ①：R0 匹配瞬间「零 OCR 自动同步本局禁选」（纯底层升级 · 零新增 UI）

### 1.1 协议依据与捕包放行（已过实局 `8,757` 帧字节自审）
- **捕包零改造底座**：PC [windows_capture.py](file:///D:/download/prts-stronghold-main-embed/electron/prts_battle_core/windows_capture.py) 与 Android VPN 已按进程/全流捕获（天然覆盖组队服连接），仅需在消息白名单（`_STRONGHOLD_DEFER_IDS` / `DOWN_MIN`）新增放行 **`down 802`**（`MsgAutoChessTeamStatusDn`）。
- **只读本局禁选盟约与禁选棋子（红队实测避坑）**：
  - 实局验出 `down 802[0]`（`t=16.89s` 匹配中）禁选为空，**`down 802[1]`（`t=16.90s`，早进 R1 `~135s`）完整包含与 `down 300` 100% 一致的全部 `10` 条禁选盟约（`xxxShip`）及每条下属 `list(u16 chess_identifiers)` 禁选棋子**；
  - **空包保护**：仅当 `down 802` 解出的禁选列表非空时才写入状态（严禁用 `802[0]` 空帧覆盖已有禁选）；
  - **零多余功能**：不新增选策推荐、不做怪池预警、不展示地图/首领/协议号。

### 1.2 零新增界面约束（严禁重复造轮子）
- **仅优化检测输入源，不新增任何 UI 卡片或重复筛选列表**：拿到 `down 802` 禁选后，**直接复用现有 `bannedCovenants` 状态通道**灌入主窗口与现有筛选逻辑——主窗口右侧既有的禁选筛选与排序完全保持原样、一行新 UI 都不加。
- **体验收益与兜底**：彻底解决 Windows 截图 OCR 遮挡/切屏漏扫问题，并让 **Android 免 Root 端首次拥有 R0 自动禁选**；无抓包时平滑降级原 OCR，进 R1 后自然由 `down 300` 接管；纯净版 Lite 仅静默同步禁选字段，不引入攻略模块。

---

## 2. 模块 ②：局内防呆微提醒（主动技就绪 / 免费刷新 · 支持一键开关）

### 2.1 协议依据（红队实测：100% 报文自包含，零外部黑板查表风险）
- **商店头部**（`down 306 / 354` 第 `4..10` 字节）：读取 `coin`（偏移 1）与 `freeRefreshCnt`（偏移 5）；当 `freeRefreshCnt > 0` 时触发 **`↻ 免费刷新 ×N`** 提醒。
- **策略主动技**（`down 306 / 354` 尾部 `skill_id + 13B 'BBBBBii'`，实局 106 帧零错校验通过）：精确解出 `skillId`、`isActive`、`cost`、`usedCount`、`limitedCount`、`availableRound`、`unlockCurValue`、`unlockTarValue`：
  - 当 `isActive == true && usedCount < limitedCount && coin >= cost && round >= availableRound` 时，触发 **`⚡ 策略主动技可用（X费 · used/limited）`**（实局中 R2/R3 均实测抓到 0 费主动技漏放！）；
  - 当 `!isActive && unlockTarValue > 1 && unlockCurValue > 0 && unlockCurValue < unlockTarValue`（自带分子分母，无需外部查表）且仅差 1 步解锁时，可选轻量提示 **`◆ 主动技即将解锁（cur/tar）`**。
- **红队自审主动剔除项**：实局核验 `effectStatus.progressStatuses` 仅含当前单值（如 `(4,)`/`(12,)`）而**不含目标分母阈值与任务文案**，为避免硬编码或误报，本轮**不接入 `effectStatus` 猜测式成长提醒**，严守 100% 协议真值自包含。

### 2.2 交互定型：一键关闭 / 一键打开（持久记忆）
- **严守备战期限定**：仅在 `livePhase === 'prep'` 且至少命中 1 条防呆条件时出现；**用完对应技能/免费刷新或进入战斗期（`self / assist / boss`）毫秒级自动清零退场**。
- **一键开关交互（用户拍板核心要求）**：
  - **极顶边丝带按钮**：命中条件时，丝带内出现可点击锐角按钮 **`⚡ 主动技未用 +N ▴`**（开启态）或静音灰态 **`提醒已关 (N) ▾`**（关闭态）；
  - **1 次点击即时切换**：点丝带按钮（或点下方防呆条末尾 `✕ 一键关闭提示`）立即收起/重新展开丝带下方的 1~3 条防呆微条，**无需进设置页找开关**，且本地持久化记住用户偏好（默认开启，关掉后整局/后续局保持静默直到玩家再次一键点开）。
  - **不抢鼠标拖拽**：按住左键拖拽干员时同步随 HUD 进入 Ghost 全穿透，防误触。

---

## 3. 模块 ③：HUD 展开界面新增「叠层曲线」页签（双层半透明 Area 面积图）

### 3.1 协议依据（红队实测：`up 339` 275/275 零错解出且 100% 归因干员）
- **捕包白名单补齐**：`windows_capture.py` 的 `_STRONGHOLD_DEFER_IDS` 与 Android `StrongholdWireDecoder.java` 放行上行 **`up 339`**（当前尚未在白名单中）。
- **`up 339`（`AutoChessBattleSceneSelfBattleAddBondUp`）**：精确布局 `>iHH`（`sourceInstId(i32), reqSeq(u16), count(u16)`）+ `count × >BBHH`（`isTemp(u8), bondIdentifier(u8), addCount(u16), totalCount(u16)`）；**实局 275 帧 `0` 解析错误，只要从 `300 + 302 + 306 + 354` 汇总维护 `inst_id -> chess_id` 表，275/275 条 `sourceInstId` 100% 精确映射至具体干员**。
- **`up 341 op=12`（`ADD_BOND_LAYER`）**：`[seat, bondIdentifier, isTemp, addCount, totalCount]`，补齐 R14/R15 Boss 战期间叠层增量。
- **双源合流防缺数铁律（红队校准）**：实局验出 `up 339` 在部分体系中仅记录永久层增量，而临时层 `temp_stacks` 实时位于 `7B` 盟约帧（`down 302 / 306 / 328`）；因此 **Area 曲线每回合快照主轴以 `7B` 盟约帧（`base_stacks` + `temp_stacks`）为基准真值，并叠加 `up 339` / `up 341 op=12` 做回合内实时跳升与 `sourceInstId` 产层发动机拆解**。
- **可见域边界严守**：`up 339` 来源归因仅属**本机席位**，产层发动机榜明确标示「本机实测归因」，**严禁在队友席位留空零占位**。

### 3.2 HUD 展开面板挂载与 Area 视觉定型
- **新增页签（Full & Lite 双产品同享）**：
  - **完整版（`stronghold`）**：[HudStripApp.tsx](file:///D:/download/prts-stronghold-main-embed/src/desktop/HudStripApp.tsx) 展开次级页签扩为 `本回合跟打 / 出装 / 出怪预告 / 漏兜·DPS / 描框预选 / 叠层曲线`（`HudRibbonTab` 新增 `'stacks'`）；
  - **纯净版（`telemetry`）**：扩为 `牌池·出怪 / 漏兜·DPS / 叠层曲线`；
  - 严格维持顶边丝带与下方展开卡左右 100% 全宽齐平，严走四套终端主题变量。
- **双层半透明渐变 Area 面积图（复用 `DpsAreaChart` + `prtsChartKit.ts` 体系）**：
  - **顶部盟约切换条**：按本局实际叠层量降序排列盟约芯片（如 `叙拉古 · 346` / `伊比利亚 · 334` / `灵巧 · 287` / `谢拉格 · 213`），配「显示临时层包络」复选开关；
  - **4 枚紧凑 KPI 锐角块**：当前总层（永久+临时）、单回合峰值净增、头号产层发动机占比、采样回合区间；
  - **Area 曲线绘制规范**：
    - 后层（总层数包络 = 永久 + 临时）：`ochre` 柔和半透明渐变填充（`0.22 → 0.08 → 0.01`）+ 虚线顶边；
    - 前层（永久层主曲线）：`blue` 主题色渐变填充（`0.54 → 0.24 → 0.03`）+ `2px` 锐利折线；
    - **数学钳制**：平滑曲线必须对控制点做单调区间钳制（严禁 `0 → 0 → N` 拐点向下跌穿 X 轴基线），Y 轴刻度取整步进；点击/悬停任意回合 `R01~R15` 在底行读出该回合永久层、临时层与单回合净增。
  - **底部紧凑双列「本机产层发动机 Top 4」**：基于 `up 339` `sourceInstId` 映射干员/装备名，横向占比条展示 `+N永 / +M临 · X%`。

---

## 4. `01` 实装文件白名单与验收门禁

- **Python 采集层**：`electron/prts_battle_core/windows_capture.py`、`wire.py`、`stats.py`、`analyzer.py`、`live.py` + `tests/test_windows_battle_report.py`
- **Android 同构层**：`android/src/com/prts/stronghold/mobile/StrongholdWireDecoder.java`、`BattleCaptureState.java`、`OverlayService.java` + `VpnCodecAndWireTest.java`
- **共享前端层**：`src/desktop/battleReportData.ts`、`battleReports.ts`、`hudTelemetryViewModel.ts`、`HudStripApp.tsx`、`battleReports.css`、`desktop.css`、`prtsChartKit.ts`、`MobileApp.tsx`、`MobileGuide.tsx` + 对应单测
- **验收门禁**：
  1. 用实局 `raw_tcp_chunks.bin` 黄金回放验证：`down 802[1]` 10/10 零 OCR 禁选盟约与 `down 300` 完全一致且空帧 `802[0]` 不误清空、`down 306/354` 检出 R2/R3 漏放 `aceffect_band_90`、`up 339` 275/275 零错归因干员 + `7B` 与 `341 op=12` 还原叙拉古 `346` / 伊比利亚 `334` / 灵巧 `287` / 谢拉格 `213` 曲线；
  2. 全量单测（TS + Node + Python + Android Java）与三端构建全绿；
  3. 四套终端主题 × 三档字号（`std/lg/xl`）× 多视口真窗盲测：验证 R0 无新增冗余卡片/无外露协议号与怪池选策噪音、局内防呆一键开关状态持久化与进战秒退、HUD 展开「叠层曲线」Area 无下冲且顶底 100% 齐平、纯净版 Lite 产品边界严格隔离。
