---
name: skland-import
description: >-
  Periodically scrape, curate, deduplicate, enrich, validate, and import Arknights Stronghold
  Protocol lineups from Skland (https://game.skland.com/arknights/stronghold-guide) into
  production Cloudflare D1 prts-stronghold-db as official plaza comps.
---

# 森空岛卫戍攻略周期迁移入库 SOP

## 适用触发场景
- 用户要求将森空岛卫戍攻略站（`https://game.skland.com/arknights/stronghold-guide`）指定日期/近几日的新增优质阵容批量迁移至线上广场（Cloudflare D1 `prts-stronghold-db`）。

## 执行步骤
1. **增量采集与已有库去重**：
   - 先用 `curl.exe -4 -sS "https://api.prts325.top/v1/comps/sync"`（经 stdin 管道给 `node -e`）拉取线上已有阵容与 `plaza-skland-*` ID 集合；
   - 优先使用当前宿主共享浏览器工具（如 T3 Code `preview_*`）或浏览器子代理打开森空岛攻略站（若未登录则暂停提示用户在当前标签页完成登录后继续，复用同一会话登录态），抓取目标时间段阵容详情并剔除已存在 `guideId`。
2. **质量预筛与同质合并**：
   - 剔除仅贴终盘 8 人零运营文字的灌水帖，仅保留点赞/收藏达标或运营说明完整的优质方案；
   - 按「策略家 + 核心阵营/主 C + 终盘骨架」聚类去重，将差异极小的同质变体合并为分支说明；
   - **默认先输出预筛与去重清单请用户确认后再写库**（除非用户已明确指示跳过预筛直接上传）。
3. **口径补全与数据建模**：
   - 统一入库字段：`id = 'plaza-skland-<guideId>'`、`source_kind = 'plaza'`、`author_id = NULL`、`author_nickname = '官方'`、`season_id = catalog.seasonId`（严格锚定当前活跃序列如 `seq1`，严禁混入 `seq0` 历史归档池）、`status = 'visible'`；
   - 依据游戏资料与攻略正文补全前/中/后期 3 阶段（15 回合节奏）、推荐本数、整备区与策略家备注；注意区分策略家名与同名/关联干员名（如 `band_pith` 策略家名为 `Pith` 而非干员名 `盟约·辅助干员`）。
4. **本地强校验与 SQL 生成**：
   - 在临时脚本（放 `scratch/`，不污染 Git 跟踪目录）中对每条阵容依次通过：`getActiveSeasonCatalog()` 干员/装备/策略家/盟约白名单、`computeLineupAlliances()`、`recomputeDerivedRounds()`、`validLineup()`（`src/shared/lineupValidator.mjs`）与 `workshopLineupToMetaCompGuide()` 零异常校验；
   - 导出幂等 `INSERT ... ON CONFLICT(id) DO UPDATE` SQL 至被 `.gitignore` 忽略的 `work/skland-import-<date>.sql`。
5. **生产 D1 写入（防增量同步时间差铁律）**：
   - **SQL 中的 `updated_at` 以及 `comp_json` 内的 `$.updatedAt` 严禁硬编码或由脚本提前生成，必须由 D1 服务端在执行瞬间使用 `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')` 写入**（避免 `npx wrangler` 冷启动耗时导致 `updated_at < 线上客户端 lastSyncAt`）；
   - 从 `cloudflare/` 目录静默读取 `..\work\secrets\cloudflare-api-token.txt`（严禁回显密钥），记录写入前 30 秒的 UTC ISO 作为校验基准 `$sinceIso`，执行 `npx wrangler d1 execute prts-stronghold-db --remote --file ..\work\skland-import-<date>.sql --json`，断言 `success === true` 且影响行数与入库条数一致。
6. **线上增量同步端到端验收**：
   - 用 `curl.exe -4 -sS "https://api.prts325.top/v1/comps/sync?since=$sinceIso&season=<catalog.seasonId>"` 经 stdin 管道传给 `node -e`（**必须带 `?since=` 测增量链路，不可只测无参全量接口**）；
   - 断言 `ok === true`、本次新增 `plaza-skland-*` 全部返回、`authorNickname === '官方'`、`updatedAt > sinceIso` 且 `updatedAt === lineup.updatedAt`。

## 避坑检查点
- [ ] 是否已对比线上已有 `plaza-skland-*` 并完成同质去重与零文字灌水过滤？
- [ ] 每条阵容是否全部通过 `validLineup()` 与 `workshopLineupToMetaCompGuide()` 零异常校验？
- [ ] SQL 中 `updated_at` 与 `$.updatedAt` 是否全部由 D1 服务端 `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')` 生成？
- [ ] 是否实测了带 `?since=` 的 `api.prts325.top/v1/comps/sync` 增量返回且零回显任何密钥？
- [ ] 临时脚本与 `work/*.sql` 是否均未进入 Git 暂存区？
