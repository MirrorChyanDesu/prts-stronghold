# PRTS Stronghold 隔夜无人值守全端混沌盲测与清零晨报（2026-12-08）

> **执行窗口**：`2026-12-08 01:53 ~ 07:00 (+08:00)` ｜ **最终源码基线**：`f0a409d`（`origin/main` 实时同步）  
> **调度合规核验**：**100% 纯 Gemini 4 算力闭环**（`antigravity / gemini-4-neon` high × 24 次 + `antigravity / gemini-4-hydrogen` high × 12 次 = **36/36 独立子智能体任务**，**0% 原生 Claude 模型调用**）  
> **全量自动化验证**：`665/665` 全绿（`tsc --noEmit` + TS `354` + Node `189` + Python `83` + Android Java `9` + Cloudflare Worker `30`）

---

## 1. Priority #1 P0 根治：HUD 悬浮窗消失（`860b3c4`）

- **根因定位（6 层叠加）**：① `floating` 层级在无边框全屏游戏重夺焦点时易被压底；② 异步关窗/重建时旧窗 `closed` 事件误清现役 `hudWindow` 引用；③ `tempHidden` 临时隐身在异常中断时缺少看门狗自愈；④ 混合 DPI 双屏（实机验证：`2048×1152 @ 1.25×` ↔ `1280×720 @ 2.0×`）跨屏 `setBounds` 漂移与 Win32 iconic 坐标污染；⑤ 缺少误隐身后快捷强召回通道；⑥ 拖窗幽灵鼠标穿透状态不同步。
- **根治措施**：恢复 `'screen-saver'` 置顶与 `onGameFocusRegained` 复申；补齐 `hudWindow !== win` 竞态隔离与 `hudWindowReady` 守卫；新增 `tempHidden` 兜底自动清零、4D 混合 DPI `setHudBounds` 重试与越界坐标拉回；新增 4s 快速关→开自动强召回及右键强召回 `hud.recall()`；主进程 IPC/监听器 `dispose()` 100% 清零（`16 → 0`）。
- **真机双屏实测验收（R3~R12 连续 10 轮）**：`10× 80ms` 疯狂连点 + `20×` 常规开关 + `24×` 异 DPI 跨屏迁移 **`maxDriftPx = 0 px`** + 隐身恢复 `0 px` 漂移 + 真渲染崩溃自动重载 / 3 次熔断 / 重新复活全过，`dispose()` 后 IPC / `screen` 三监听 / `before-quit` / 快捷键残留均为 **`0`**。

---

## 2. 12 轮独立 Electron 45 真窗盲测收敛轨迹

> 覆盖全部 4 大产品表面（PC 完整版 + HUD 2.0 + GameOverlay + MuMu 抽屉、PC Lite、公网 Web 广场桌面/平板/移动端、Android Full/Lite + 无线副屏）× 4 套主题 × 3 档字号 × 离线 HTML/2× PNG 导出 × 主进程异步/安全/浸泡压测。

| 轮次 | 测试基线 | P0 | P1 | 高优 P2 | 核心覆盖与收敛成果 |
| :---: | :---: | :---: | :---: | :---: | --- |
| **R1** | `860b3c4` | 0 | 10 | 10 | 抓出叠加层碰撞、1024 矮屏弹窗裁剪、副屏/Lite 超长名溢出、剪贴板降级、主进程同步 IP/监听泄漏 → **`c0194b7`** |
| **R2** | `c0194b7` | 0 | 3 | 9 | 抓出离线导出 Boss 零伤口径差、HUD 极窄裁剪、`report-store`/`storage-manager` 同步 IO 阻塞（`132.6ms`）→ **`3a81629`** |
| **R3** | `3a81629` | **0** | **0** | 11 | 首次全端 `0 P0 / 0 P1`；补齐 DPS 均值标签避让、`fetchMe` 防御、主进程协议异步化与 1080p 叠加层 → **`e81fc0c`** |
| **R4** | `e81fc0c` | 0 | 1 | 4 | 压测抓出 Web 广场切页长帧（`18` 帧 / `155.5ms`）；Memo + `startTransition` + `content-visibility` 根治 → **`bc89d25`** |
| **R5** | `bc89d25` | **0** | **0** | **0** | 全线首达清零；Web 广场切页长帧 **`18 → 0`（`-100%`）**；硬化 4 项低优 P2（含畸形 URL 容错）→ **`729104b`** |
| **R6** | `729104b` | **0** | **0** | 1 | 抓出移动端展开波次 `w.enemies` 空值 → 补齐双端防御 → **`80a5e28`** |
| **R7** | `80a5e28` | 0 | 1 | 0 | 抓出 `StorageManagerPanel` 残缺载荷未全覆盖可选链与 `usbReverse` 判空 → 彻底扫清 → **`f9bc778`** |
| **R8** | `f9bc778` | **0** | **0** | **0** | 全线 `0 P0 / 0 P1 / 0 高优 P2`（R8B `0/0/0/0`，四端 300 包洪峰 `0` 长帧、`DOM Delta = 0`） |
| **R9** | `f9bc778` | 0 | 3 | 4 | **对抗混沌专项**：XSS/Zip-Slip/暴力认证/90s 浸泡全过；抓出 HTTP 200 非法 JSON/`{}`、损坏鉴权缓存、`seats: null`、`posts: null`、副屏 `seq` 回退 → **`b8d9349`** |
| **R10** | `b8d9349` | **0** | **0** | **0** | **清零 #1**：R9 全部 12 项 100% CLOSED（R10A/R10B 均 `0/0/0/0`，R10C 迁移损坏文件 `0` 复制） |
| **R11** | `b8d9349` | **0** | **0** | 1 | **玩家全链路 + 并发竞态**：`src/` 连续 #2 清零；R11C 抓出 `report-store` 异步迁移并发写入滞留竞态与 `refreshPin` 未清限流 → **`f0a409d`** |
| **R12** | `f0a409d` | **0** | **0** | **0** | **终局清零 #3**：R12A `0/0/0`、R12B **`0/0/0/0`**、R12C **`0/0/0/0`**（迁移并发写入 `20/20` 追平、冷态→热路径 `0` 同步 FS） |

### 关键性能与安全量化终值（`f0a409d` / R9C & R12C 实测）
- **主进程异步与零泄漏**：`storage-manager` / `report-store` / `hot-update` / `plaza-net` / `lan-sync` / `hud-overlay` 全模块 **从冷态到热路径 `0` 次同步 FS**、`ELD max` 均 `< 18 ms`、`dispose()` 后 IPC（`6/6/7/2/5/16 → 0`）与事件/定时器/端口 **100% 归零**。
- **90 秒连续浸泡（R9C）**：`1,350` 包（`15 pkt/s`，含 5.2% 脏包）+ 9 次切主题 + 6 次切面板 → `0` 崩溃 / `0` 报错，主进程 `30s→90s` HeapUsed **`0.00 MB` Delta**，PC Full `DOM Delta = 0`，HUD 2.0 **`0` 长帧 & `DOM Delta = 0`**。
- **四端 300 包 @ 40.1 pkt/s 洪峰（R12C）**：Full / Lite / HUD 2.0 / Web Plaza 全员 **`0` 长帧 / `0` LongTask / `100%` 恢复 / 60× 稳态 `DOM Delta = 0`**。
- **安全对抗（R9A/R9B/R9C/R12）**：UI + 离线 HTML + 2× PNG 全链路 XSS **`window.__XSS === undefined`**；`lan-sync` 300 次错 PIN 限流 + `authFailures <= 256` 防 OOM + 10/10 路径穿越 `0` 泄露；`hot-update` 16/16 篡改/无效签名/Zip-Slip 攻击 **100% 拒绝**。

---

## 3. 本夜提交台账（`860b3c4` .. `f0a409d`，10 个提交）

| Commit | 分类 | 核心改动摘要 |
| :---: | :---: | --- |
| `860b3c4` | `[涉原生底壳]` + `[前端热更]` | HUD 悬浮窗消失 6 层根治（`'screen-saver'` 置顶、竞态隔离、混合 DPI 纠偏、4s/右键强召回） |
| `c0194b7` | `[前端热更]` + `[涉原生底壳]` | 叠加层零碰撞、1024 矮屏弹窗、副屏/Lite 超长名与顶栏齐平、剪贴板降级、主进程 `dispose()` 与 IP 缓存 |
| `3a81629` | `[前端热更]` + `[涉原生底壳]` | Boss 未达门槛导出同源、HUD 折叠条零裁切、720p 策略师简称、`report-store`/`storage-manager` 全异步 |
| `e81fc0c` | `[前端热更]` + `[涉原生底壳]` | DPS 均值标签避让、`fetchMe` 防御、1080p 叠加层、`prts://` 协议异步化与 `hot-update`/`plaza-net` `dispose()` |
| `bc89d25` | `[网页广场]` + `[前端热更]` + `[涉原生底壳]` | Web 广场切页长帧 `18 → 0`（5.1× 提速）、HUD `sm` 千万伤防裁切、`storage-manager` 零同步热路径 |
| `729104b` | `[前端热更]` + `[网页广场]` + `[涉原生底壳]` | `LanSyncDialog` `peerCount`、HUD 中档三满阈值、畸形 URL 兜底、`storage-open-dir` 异步化 |
| `80a5e28` | `[前端热更]` | 移动端波次展开 `w.enemies` 判空与存储面板 `sizes` 防御 |
| `f9bc778` | `[前端热更]` | 彻底补齐 `StorageManagerPanel` `sizes`/`cDriveResidues` 与 `LanSyncDialog` `usbReverse` 残缺载荷防御 |
| `b8d9349` | `[前端热更]` + `[网页广场]` + `[涉原生底壳]` | HTTP 200 非法 JSON/`{}` 严检、损坏鉴权缓存自愈与清理前缀扩展、热更中文错译、移动端 `seats: null`、副屏 `seq` 单调与 403、长首领名截断、迁移损坏文件预过滤 |
| `f0a409d` | `[涉原生底壳]` | `report-store` 异步迁移并发写入/删除追平与 `getConfigAsync()`、`lan-sync` 换码清 `authFailures`、`storage-manager` 冷态 0 同步 FS |

---

## 4. `3.1.2` 双端测试热更推包与双源校验（已完成）

> 严格按 `.agents/skills/prts-kv-hotupdate` 执行，已包含自 `9c42bbf` 起的全部 **57 份** `assets/fonts/misans/*` 增量字体资源；**公开端 `3.0.1-p4` / `3.0.0-p9` / `3.0.0-p7` 与公网 Web 广场均保持 100% 未改动**。

| 产品 / 平台 | 新测试补丁 | 体积 | SHA-256（前 16 位） | 双源与国内直连验收 | 锁定公开通道 |
| --- | :---: | :---: | :---: | --- | :---: |
| `stronghold/win` | **`3.1.2-p28`** | `6,958,116 B` | `63c383d077426355` | OSS `accept-ranges: bytes` + KV `x-prts-asset-origin: kv` + EdgeOne 直连刷新通过 | `3.0.1-p4` / `3.0.0-p9` 未变 |
| `telemetry/win` | **`3.1.2-p26`** | `6,585,496 B` | `0e5d5cdcbb1b1d4e` | OSS `accept-ranges: bytes` + KV `x-prts-asset-origin: kv` + EdgeOne 直连刷新通过 | `3.0.1-p4` / `3.0.0-p7` 未变 |

---

## 5. 公司换机后待人工拍板清单（未擅自发布）

1. **`05｜发布总闸` — 公开端 `3.0.1-p5` 热更放量**（需在 `05` 拍板）：合并 `6bd7480`..`b8d9349` 全部纯 `src/` 前端修复（含收藏防回弹、叠加层/弹窗/导出/副屏/畸形接口容错，严守保密红线不提未发布 `3.1.2` 原生能力）。
2. **`05｜发布总闸` — 网页广场 `plaza.prts325.top` 部署**（需在 `05` 拍板）：`npm run build:plaza` + `wrangler deploy -c wrangler.plaza.toml`，上线收藏防回弹、切页 0 长帧性能升级（5.1× 提速）及评论/留言板/畸形 URL/剪贴板防错。
3. **`01｜总控` — 可选重编 `3.1.2` 便携测试 EXE**（按需激活主进程原生修复）：运行 `scripts/build-windows.ps1` 将 `860b3c4`..`f0a409d` 中的 Electron 主进程修复（HUD 悬浮窗消失 6 层根治、全异步零同步 FS、并发迁移追平、换码清限流、全模块 `dispose()` 归零）打包进 `release/test-3.1.2/` 实机终验；当前纯前端改动已通过 `3.1.2-p28` / `3.1.2-p26` 即刻可测。
