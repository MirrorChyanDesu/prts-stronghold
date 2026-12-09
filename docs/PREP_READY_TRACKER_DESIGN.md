# PRTS Stronghold · 准备就绪状态实时追踪与整备节奏复盘（定型设计与实装拆单）

> 本文档由 `06｜需求预演 & 产品想法` 经实局 `8,757` 帧协议校验与 HTML 交互原型演练定型归档（v2 极简版已获用户拍板），面向 **`3.1.2+` 新底壳（Windows + Android × 完整版 & 纯净版同享）**，供 `01｜总控 & 四端客户端` 按下方契约与文件白名单直接实装。
>
> **实装重绘红线（`AGENTS.md` §3）**：仓外 HTML 原型仅锁定坐标泊位、状态机与字段口径；实装必须 **100% 重绘为 PRTS 原生组件体系**（`2px` 锐角、`3px` 主题色左边框、顶底全宽齐平、桌面双列工业终端语言，严禁照搬圆角胶囊窄卡或外露尺寸规格术语，全端严走四套终端主题变量）。  
> **发版保密红线（`AGENTS.md` §4）**：本特性依赖底壳透出 `down 310` 字段，仅面向 `3.1.2+` 新底壳落地；现网 `3.0.1` 公开热更 `notes` 严禁提及本特性或新底壳预告。

---

## 1. 协议依据与实局真值校验

- **核心报文**：服务端在下行 `down 310`（`AutoChessBattleScenePlayerStatusDn`）与 `down 302`（`AutoChessBattleSceneChangeStatusDn`）中，每席 14 字节 `RunTimeScenePlayerStatus` 明文广播了每个席位的实时就绪态与连接态：
  - 偏移 `0`：`uid`（`1~4` 席位号）
  - 偏移 `1`：`finished`（淘汰/结束标志）
  - 偏移 `2`：`connection`（`AutoChessPlayerConnectStateType`：`1 = ONLINE`、`2 = MISS_CONN` 断线重连、`3 = QUIT` 退出）
  - 偏移 `6`：`state`（`AutoChessPlayerGameStateType`：`0/1` 加载未/已就绪、**`2 = PREPARATION_NOT_READY` 未准备**、**`3 = PREPARATION_READY` 已准备**、`4/5` 战斗进行/打完）
- **实局验证**：任何队友点击「准备 / 取消准备」（`up 307`）后，服务端 `30~110ms` 内向全场广播单席 16 字节 `down 310`（含席位号与 `state = 3 / 2`）。
- **官方截止时间**：`down 302` 场景头偏移 `3..10` 为 `int64` `forceEndTs`（Unix 秒），一并读出供实时准备倒计时兜底。

---

## 2. 已拍板产品交互定型（v2 极简克制版）

### 2.1 局内实时展示（零增高、无跳秒噪音）
- **触发条件**：仅当 `livePhase === 'prep'` 且多人存活（存活席位 `>= 2`）时显示；进入 `self / assist / boss / settle` 等非备战阶段**立刻自动退场**，常态零占位。
- **统一四态锐角徽标（文案极简，不显示跳秒计时）**：
  1. **已准备**（`connection == 1 && state == 3`）→ 绿标 **`✓ 就绪`**
  2. **未准备**（`connection == 1 && state == 2`）→ 统一只显示 **`未准备`**
     - 场上 `>= 2` 名存活队友未准备时：平静低饱和灰标（零干扰）；
     - 场上仅剩最后 `1` 名存活在线队友未准备（`3等1` / `2等1`）时：文案**仍只显示 `未准备`**，仅对该席位叠加温和琥珀边框与左导引色高亮，余光一扫即可定位。
  3. **断线防误伤**（`connection == 2 MISS_CONN` 或 `3 QUIT`）→ 冷静灰标 **`断线中`** / **`已退出`**（优先级高于 `未准备`，避免误伤掉线队友）。
  4. **已淘汰**（`hp <= 0 && finished`）→ 不计入准备分母，保持原有「淘汰」表现。
- **四端落点**：
  - **PC 穿透左侧 4 队友伴生条**（`GameOverlayApp.tsx` + `shopOverlay.css`）：复用 `.go-comp-row` 顶行右侧现有 pill 槽位（0px 增高）；极顶边丝带（`HudStripApp.tsx`）仅在 `3等1` 时轻提示 `3/4 · 1席未准备`（无跳秒）。
  - **Android 原生左侧伴生条**（`OverlayService.java`）：在准备期 `bonds` 视图右上 pill 位同构渲染四态 `TextView`（严守 `FLAG_NOT_TOUCHABLE | FLAG_NOT_FOCUSABLE`）。
  - **PC 主窗口 / MuMu 抽屉 / 纯净版 / 无线副屏**（`SeatTelemetryStrip.tsx` / `MobileSecondScreen.tsx`）：在每席头部复用同源四态标，顶部仅给单行轻进度提示（`准备进度 3/4 · 1席未准备`）。

### 2.2 赛后复盘展示（只保留四席汇总表，不进离线导出图）
- **默认态**：在战报总览（`BattleReportRounds.tsx`）挂载一条**默认收起**的「整备节奏复盘」单行汇总条（如：`整备节奏复盘 · 3等1累计 244.2s · 主要卡点 1席（205.0s） [展开明细 ▾]`）。
- **展开态**：**仅显示一张 4 席汇总表**（不展开逐回合 R01~R15 时间轴，保持简洁克制），包含 5 列：
  1. `席位`
  2. `3等1独等全队`（总秒数 + 占比进度条，按时长降序）
  3. `最后就绪 / 超时未点`（如 `6次 (含超时1次)`）
  4. `取消准备`（`3 → 2` 次数）
  5. `均耗时`（单回合平均就绪秒数）
- **导出边界**：仅在软件/副屏战报页内查看，**不写入**离线 PNG 长图与 HTML 导出海报。

---

## 3. 双端数据契约与防失真规则

### 3.1 后端快照新增字段（Python `stats.py` 与 Android `BattleCaptureState.java` 同构）
- **实时字段**（写于战报快照顶层）：
  - `player_game_states`: `Record<seat, int>`（保留原始 `0..5` 枚举，一次解封，未来扩展加载/打怪速度免改底壳）
  - `player_conn_states`: `Record<seat, int>`（保留原始 `1..3` 连接态枚举）
  - `prep_force_end_ts`: `int | null`（来自 `down 302` 头部 `forceEndTs`）
- **赛后累计字段**（写于战报快照顶层 `prep_pace`）：
  ```json
  {
    "total_solo_wait_sec": 244.2,
    "seats": {
      "1": { "solo_wait_sec": 205.0, "last_ready_count": 6, "timeout_count": 1, "cancel_count": 2, "avg_ready_sec": 67.6, "valid_rounds": 9 },
      "2": { "solo_wait_sec": 9.3,   "last_ready_count": 3, "timeout_count": 2, "cancel_count": 8, "avg_ready_sec": 54.9, "valid_rounds": 9 }
    }
  }
  ```
- **4 条防失真硬规则**：
  1. **TCP 瞬刷 / 重连补帧过滤**：若某回合准备期观测总时长 `< 1.0s`，仅刷新即时布尔态，**严禁计入** `solo_wait_sec`、`last_ready_count`、`timeout_count` 与 `avg_ready_sec`；
  2. **掉线免误伤**：仅剩 1 人未准备但该席 `connection != 1` 时，**暂停** `solo_wait_sec` 累计；
  3. **淘汰动态剔除**：`hp <= 0 && finished` 的席位自动移出当回合存活集合；
  4. **低延迟推送**：Python `live.py` 的 `progress` 变更签名纳入 `player_game_states` 与 `player_conn_states`，队友点准备 `≤ 200ms` 刷新前端。

### 3.2 顺手修补 1 处既有双端阶段口径差异
- `src/desktop/hudTelemetryViewModel.ts` 中 `isCombatOrLeakPhase` 补齐协议真实阶段名 `'self'`（对齐 Android `OverlayService.java:392`），避免离开 `prep` 进防守波次时伴生条滞留备战视图。

---

## 4. `01` 实装文件白名单与验收门禁

- **Python 采集层**：`electron/prts_battle_core/wire.py`、`stats.py`、`analyzer.py`、`live.py` + `tests/test_windows_battle_report.py`
- **Android 同构层**：`android/src/com/prts/stronghold/mobile/StrongholdWireDecoder.java`、`BattleCaptureState.java`、`OverlayService.java` + `VpnCodecAndWireTest.java`
- **共享前端层**：`src/desktop/battleReportData.ts`、`battleReports.ts`、`hudTelemetryViewModel.ts`、`GameOverlayApp.tsx`、`shopOverlay.css`、`HudStripApp.tsx`、`SeatTelemetryStrip.tsx`、`BattleReportRounds.tsx`、`MobileSecondScreen.tsx` + 对应单测
- **验收门禁**：
  1. 用实局 `raw_tcp_chunks.bin` 回放验证 R1~R15 过滤 `<1.0s` 瞬刷后与真值一致（1席独卡 `205.0s`、R13 超时未点、R15 压哨就绪）；
  2. 全量单测（TS + Node + Python + Android Java）与三端构建全绿；
  3. 四套终端主题 × 三档字号（`std/lg/xl`）× 关键视口（含 390px 副屏）真窗看图盲测：确认备战期伴生条 0px 增高、未准备文案严格仅显「未准备」、进战斗干净退场、赛后仅显 4 席汇总表。
