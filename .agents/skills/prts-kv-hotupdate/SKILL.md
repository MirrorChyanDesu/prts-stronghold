---
name: prts-kv-hotupdate
description: >-
  Build, upload, merge, and verify Cloudflare KV hot-update patches for PRTS Stronghold
  and Stronghold Lite across native versions (2.2.0 / 2.2.3 / 2.4.0). Activate ONLY when
  the user explicitly instructs pushing a hot-update.
---

# PRTS Cloudflare KV 热更新标准作业流程（SOP）

## 适用触发场景
用户明确要求推送前端 L2 热更新（单发 `2.4.0` 自测端，或放量至 `2.2.3` / `2.2.0` 全四端）。未获明确指令严禁触发。

## 执行步骤
1. **拉取线上现网基线**：用 `curl.exe -4` 请求各目标平台 `GET /v1/manifest.json?product=<p>&platform=<pl>&channel=stable&native=<ver>`，原样保存非本次升级版本的 `uiByNative` 条目（如推 `2.4.0` 时锁死 `2.2.0`/`2.2.3`；推公开 `p4` 时锁死更高版本的 `2.4.0-pN`）。
2. **盘点底壳缺失增量资源**：对比目标原生壳构建 commit 至当前 `HEAD` 新增的被默认排除目录文件：
   `git -c core.quotepath=false diff --name-only --diff-filter=A <native-base-commit>..HEAD -- public/assets/avatars public/assets/battlefields public/assets/strategies`
   去掉 `public/` 前缀后拼入 `--include-assets`（连续推自测补丁时每次都必须完整携带，防止槽位替换丢图）。
3. **构建与防缓存冲突命名**：执行对应产品构建后调用 `node scripts/build-hot-patch.cjs`。若目标 `<tag>`（如 `hot-p4`）历史上曾上传过任何测试包，**必须**指定全新 `--url-base https://cdn.arknightsprts.ggff.net/releases/hot-p<N>-<rev>`，严禁覆盖旧 URL。
4. **上传 KV 与合并清单**：`PUT /v1/admin/releases/<url-tag>/<zip>` 上传包体，再将新签名条目与第 1 步备份的其余版本条目合并后 `PUT /v1/admin/manifest`。
5. **端到端闭环校验与复位**：
   - 逐一请求 `2.2.0` / `2.2.3` / `2.4.0` 线上 manifest，断言 `version`、`min/maxNativeVersion`、`sha256`、`signature` 及 `native === null`；
   - 实包下载新 `ui.url`（带 `-D` 响应头），断言字节长度、`sha256` 完全一致且 `x-prts-asset-origin: kv`；
   - 若期间构建过 `telemetry`，末尾必须执行 `npm run build` 使 `dist/` 停留在 `stronghold`，并同步更新 `docs/HANDOFF.md` 推送 `origin/main`。

## 避坑检查点
- [ ] 是否原样保留了其他通道的线上 `uiByNative` 条目（绝不用本地旧文件覆盖现网）？
- [ ] 目标 URL 路径是否为从未被 Cloudflare 边缘缓存过的全新路径？
- [ ] 是否完整带齐了该底壳出包后新增的全部本地图片资源？
- [ ] 实包下载校验的 `sha256` 与 `x-prts-asset-origin: kv` 是否均通过？
